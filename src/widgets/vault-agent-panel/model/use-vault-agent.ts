import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import {
  buildSystemPrompt,
  formatScreenContextBlock,
  startTurn,
  type AgentToolApproval,
  type AgentTurn,
  type ScreenContextSnapshot,
  type WaitingToolCall,
} from '@/features/vault-agent';
import {
  beginUndoTurn,
  closeUndoGroup,
  endUndoTurn,
  isAgentUndoAvailable,
  noteUndoToolSettled,
  setAsideOthersChanges,
} from '@/shared/lib/agent-undo';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';
import { refuseGate, runAgentTurn } from '@/shared/lib/llm-connection/tauri-agent-turn';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import { applyHeldWrite, closeVaultAgentTools } from '@/shared/lib/llm-connection/tauri-vault-agent-tools';

import { endsTurn, foldTurnEvent, redrawsAfter, type VaultAgentNotices } from './turn-events';
import { FINALIZE_TOOL, noteBuildStarted, noteFinalized } from './build-unfinished';
import { decideGate } from './write-gate';
import { conversationResourceKey } from './conversation-resource';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * The API-key agent's conversation. The app runs each turn (`runAgentTurn`): it asks the model,
 * runs the bundled MCP server's tools and records every send; this hook draws the turn's events
 * and answers the gate before each tool call. A turn takes its undo snapshot before the first
 * round trip; a write then applies at once when the ACP chat's write policy lets it, Ask before
 * every write is off and the snapshot was taken. Any other write waits on one card at the end of
 * the turn, which shows the exact text the person decides on.
 */

/**
 * This conversation's progress in the header's subtitle slot. Both numbers are always shown, so
 * only the digits change and the layout does not jump.
 */
export interface AgentSessionSummary {
  concepts: number;
  relations: number;
}

export interface UseVaultAgentArgs {
  provider: ConnectionProvider | null;
  /** Set only on the connect-by-address path: the typed runner address and the chosen model. Null for a named vendor. */
  localEndpoint: { baseUrl: string; model: string } | null;
  vaultPath: string | null;
  screenContext: ScreenContextSnapshot;
  projectInstructions: string | null;
  notices: VaultAgentNotices;
}

/** What one write added, in the units the header counts. */
function countWrite(name: string, args: Record<string, unknown>): AgentSessionSummary {
  const length = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  if (name === 'add_concepts') return { concepts: length(args.concepts), relations: 0 };
  if (name === 'patch_concept') return { concepts: 1, relations: 0 };
  if (name === 'add_relations') return { concepts: 0, relations: length(args.relations) };
  return { concepts: 0, relations: 0 };
}

let approvalSequence = 0;

/** A write the runner held, as the card shows it; Apply names it by the id the app holds it under. */
function waitingCall(event: Extract<AgentTurnEvent, { kind: 'writeHeld' }>): WaitingToolCall {
  return { id: event.heldId, name: event.name, args: event.args as Record<string, unknown>, shown: event.shown, shownKind: event.shownKind };
}

/** Whether an applied finalize left the map finished: written now, or already as the server would write it. */
function isFinished(reply: { isError: boolean } | { rejected: string }): boolean {
  return 'rejected' in reply ? parseNativeError(reply.rejected).code === 'tools-wrote-nothing' : !reply.isError;
}

export function useVaultAgent(args: UseVaultAgentArgs) {
  const vault = useLocalVault();
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [approval, setApproval] = useState<AgentToolApproval | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const applyLockRef = useRef(false);
  // The undo store keys its restore points by conversation, and the app its tool server; Clear starts a new one.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  /** Why this conversation's writes have no undo, when the snapshot could not be taken. */
  const [undoUnavailable, setUndoUnavailable] = useState<string | null>(null);
  const resourceKey = conversationResourceKey(args);
  const resourceRef = useRef(resourceKey);
  useLayoutEffect(() => { resourceRef.current = resourceKey; }, [resourceKey]);
  const [sessionSummary, setSessionSummary] = useState<AgentSessionSummary>({ concepts: 0, relations: 0 });
  const addToSummary = useCallback((added: AgentSessionSummary) => {
    if (added.concepts === 0 && added.relations === 0) return;
    setSessionSummary((current) => ({
      concepts: current.concepts + added.concepts,
      relations: current.relations + added.relations,
    }));
  }, []);

  const systemPrompt = useMemo(() => buildSystemPrompt(args.projectInstructions), [args.projectInstructions]);

  /**
   * Elapsed seconds, stated only after 5 s of silence: how long the person has actually waited, not
   * fake progress. The start time is set in the send handler; the effect only subscribes to the timer.
   */
  useEffect(() => {
    if (runStartedAt === null) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - runStartedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runStartedAt]);

  const stop = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setElapsedSeconds(null);
    setRunStartedAt(null);
  }, []);

  // Another vault, provider or model, or leaving the panel: the turn stops and the server goes.
  useEffect(() => () => {
    stop();
    void closeVaultAgentTools(conversationId);
  }, [stop, resourceKey, conversationId]);

  /** Connecting code changes no note, so the folder's refresh alone would not show it. */
  const readWrittenFolder = useCallback(() => {
    void vault.refresh();
    lookAtGitAgain();
  }, [vault]);

  const sendTurn = useCallback(
    async (text: string, { construction = false }: { construction?: boolean } = {}) => {
      const provider = args.provider;
      const vaultPath = args.vaultPath;
      // A restored path alone has no vault to send to; the execution path re-checks what the UI gate
      // already shows.
      if (!provider || !vaultPath || abortRef.current || applyLockRef.current) return;
      const capturedResource = resourceKey;
      const generation = generationRef.current;
      if (construction) noteBuildStarted(vaultPath);

      // A card from the last turn that was never answered is answered now: nothing.
      setApproval((current) => (current && current.status === 'pending' ? { ...current, status: 'cancelled' } : current));

      // The frame it was pressed in — it does not wait for the network.
      const started = startTurn({ text, screenContext: args.screenContext });
      const turn: AgentTurn = construction ? { ...started, construction: true } : started;
      setTurns((current) => [...current, turn]);
      setRunning(true);
      setElapsedSeconds(0);
      setRunStartedAt(Date.now());

      const controller = new AbortController();
      abortRef.current = controller;
      const active = () => !controller.signal.aborted && abortRef.current === controller && resourceRef.current === capturedResource && generationRef.current === generation;
      // The turn as its events have built it so far; the screen shows it from the last redraw on.
      let folded = turn;
      // A turn the panel no longer shows (after Clear or a vault change) is not in the list, so this draws nothing.
      const publish = (next: AgentTurn) => {
        setTurns((current) => current.map((existing) => (existing.id === next.id ? next : existing)));
      };
      let undoTurnId: string | null = null;
      const held: WaitingToolCall[] = [];
      let writesSent = 0;
      /** A write let through the gate whose result has not landed. */
      let writeOut = false;
      let reason: AgentToolApproval['reason'] = 'policy';

      // Everything below runs in try/finally: the turn reaches the app's bridge, which can reject,
      // and a skipped reset would leave the panel "running" forever.
      try {
        // The snapshot comes before the model hears the request: a write without a card needs it.
        // The MCP server writes, not the app's write commands, so a write through the app during
        // the turn stays the person's (`writesThroughApp` off, as for a coding agent).
        if (isAgentUndoAvailable()) {
          const begun = await beginUndoTurn(vaultPath, conversationId);
          undoTurnId = begun.ready ? begun.turnId : null;
          setUndoUnavailable(begun.ready ? null : begun.reason);
        }
        if (!active()) throw new DOMException('The turn was stopped.', 'AbortError');
        // Switched on mid-turn, the next write asks; switched off, it waits for the next turn.
        let askEveryWrite = readAskBeforeEveryWrite();
        folded = { ...folded, status: 'running' };
        publish(folded);
        const ran = await runAgentTurn({
          signal: controller.signal,
          turn: {
            conversationId,
            vaultPath,
            provider,
            baseUrl: args.localEndpoint?.baseUrl ?? null,
            // The address path has no default model — only that computer knows what is installed on it.
            model: args.localEndpoint?.model ?? null,
            system: systemPrompt,
            question: text,
            screenContextBlock: formatScreenContextBlock(args.screenContext),
            construction,
          },
          async onEvent(event) {
            folded = foldTurnEvent(folded, event, args.notices);
            if (event.kind === 'toolResult' && writeOut) {
              writeOut = false;
              noteUndoToolSettled(conversationId, event.callId, true);
              closeUndoGroup(conversationId);
              if (event.applied && event.outcome !== 'error') addToSummary(countWrite(event.name, event.args as Record<string, unknown>));
            }
            if (event.kind === 'toolResult' && event.name === FINALIZE_TOOL && event.outcome === 'ok') noteFinalized(vaultPath);
            if (event.kind === 'writeHeld') held.push(waitingCall(event));
            // A turn's words and totals are drawn with the tool row that follows them, as they always were.
            if (redrawsAfter(event) && (endsTurn(event) || active())) publish(folded);
            if (event.kind !== 'toolCall' || event.gate === null) return;
            if (!active()) return refuseGate(event);
            askEveryWrite ||= readAskBeforeEveryWrite();
            const decision = await decideGate(event, { vaultPath, conversationId, askEveryWrite });
            if (decision.heldBecause) reason = decision.heldBecause;
            if (decision.answer.kind === 'write' && decision.answer.apply) {
              await setAsideOthersChanges(conversationId, event.callId);
              if (!active()) return refuseGate(event);
              writesSent += 1;
              writeOut = true;
            }
            return decision.answer;
          },
        });
        if (!ran) throw new Error('desktop_bridge_unavailable');
        if (active() && held.length > 0) {
          approvalSequence += 1;
          setApproval({ id: `approval-${approvalSequence}`, status: 'pending', calls: held, reason });
        }
      } catch (error) {
        const cancelled = controller.signal.aborted || resourceRef.current !== capturedResource || generationRef.current !== generation;
        if (!cancelled) console.error('[vault-agent] turn failed', error);
        // The rejection rides behind the sentence as a runner error's detail does (`foldTurnEvent`),
        // so the card reads its code and folds the rest under Details.
        const rejection = parseNativeError(error).raw;
        publish({
          ...folded,
          status: cancelled ? 'aborted' : 'failed',
          events: [
            ...folded.events,
            cancelled
              ? { kind: 'notice', code: 'aborted', text: args.notices.aborted }
              : { kind: 'notice', code: 'failed', text: rejection ? `${args.notices.failed} (${rejection})` : args.notices.failed },
          ],
        });
      } finally {
        if (undoTurnId !== null) await endUndoTurn(conversationId, undoTurnId).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
        if (abortRef.current === controller) {
          setRunning(false);
          setElapsedSeconds(null);
          setRunStartedAt(null);
          abortRef.current = null;
        }
      }
      // The folder watch follows too; this makes the map current before the next question.
      if (writesSent > 0) readWrittenFolder();
    },
    [args, systemPrompt, resourceKey, conversationId, addToSummary, readWrittenFolder],
  );
  const send = useCallback((text: string) => sendTurn(text), [sendTurn]);
  /** Build from code: one fixed request, run as an ordinary turn with more rounds. */
  const buildFromCode = useCallback((request: string) => sendTurn(request, { construction: true }), [sendTurn]);

  /** Sends the card's writes, in order, exactly as the app held them, as one undo turn of their own. */
  const apply = useCallback(async () => {
    const vaultPath = args.vaultPath;
    const provider = args.provider;
    if (!approval || approval.status !== 'pending' || !vaultPath || !provider || applyLockRef.current || abortRef.current) return;
    applyLockRef.current = true;
    const current = approval;
    setApproval({ ...current, status: 'applying' });
    let undoTurnId: string | null = null;
    const failures: NonNullable<AgentToolApproval['failures']> = [];
    try {
      if (isAgentUndoAvailable()) {
        // The person chose to apply, so a snapshot that cannot be taken still applies and says why.
        const begun = await beginUndoTurn(vaultPath, conversationId);
        undoTurnId = begun.ready ? begun.turnId : null;
        setUndoUnavailable(begun.ready ? null : begun.reason);
      }
      for (const call of current.calls) {
        await setAsideOthersChanges(conversationId, call.id);
        const reply = await applyHeldWrite({ vaultPath, conversationId, heldId: call.id, agent: provider })
          .catch((error: unknown) => {
            console.error('[vault-agent] apply failed', error);
            return { rejected: parseNativeError(error).raw };
          });
        noteUndoToolSettled(conversationId, call.id, true);
        closeUndoGroup(conversationId);
        if (!reply) failures.push({ id: call.id, text: 'desktop_bridge_unavailable', from: 'app' });
        else if ('rejected' in reply) failures.push({ id: call.id, text: reply.rejected, from: 'app' });
        else if (reply.isError) failures.push({ id: call.id, text: reply.text, from: 'tool' });
        else {
          addToSummary(countWrite(call.name, call.args));
        }
        if (call.name === FINALIZE_TOOL && reply && isFinished(reply)) noteFinalized(vaultPath);
      }
    } finally {
      if (undoTurnId !== null) await endUndoTurn(conversationId, undoTurnId).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
      applyLockRef.current = false;
      setApproval((latest) => latest?.id === current.id
        ? { ...latest, status: failures.length > 0 ? 'failed' : 'applied', ...(failures.length > 0 ? { failures } : {}) }
        : latest);
      readWrittenFolder();
    }
  }, [approval, args.vaultPath, args.provider, conversationId, addToSummary, readWrittenFolder]);

  const cancelApproval = useCallback(() => {
    setApproval((current) => (current && current.status === 'pending' ? { ...current, status: 'cancelled' } : current));
  }, []);

  const reset = useCallback(() => {
    stop();
    void closeVaultAgentTools(conversationId);
    setTurns([]);
    setApproval(null);
    setUndoUnavailable(null);
    setConversationId(crypto.randomUUID());
    setSessionSummary({ concepts: 0, relations: 0 });
  }, [stop, conversationId]);

  return {
    turns,
    approval,
    running,
    elapsedSeconds,
    systemPrompt,
    sessionSummary,
    conversationId,
    undoUnavailable,
    send,
    buildFromCode,
    stop,
    reset,
    apply,
    cancelApproval,
  };
}
