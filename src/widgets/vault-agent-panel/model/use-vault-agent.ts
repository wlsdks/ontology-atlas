import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { atlasReadStaysInOpenedFolders, atlasWriteAppliesWithoutCard, bindsOpenedFolder } from '@/features/acp-session';
import {
  agentToolsFrom,
  buildSystemPrompt,
  CONSTRUCTION_ROUND_CAP,
  createMcpToolExecutor,
  resolveProviderAdapter,
  runTurn,
  startTurn,
  type AgentToolApproval,
  type AgentTurn,
  type McpTool,
  type ScreenContextSnapshot,
} from '@/features/vault-agent';
import {
  beginUndoTurn,
  closeUndoGroup,
  endUndoTurn,
  isAgentUndoAvailable,
  isTrackedByUndo,
  isUndoReady,
  noteUndoToolStarted,
} from '@/shared/lib/agent-undo';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { llmChat, llmChatErrorMessage } from '@/shared/lib/llm-connection/tauri-llm';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import {
  callVaultAgentTool,
  closeVaultAgentTools,
  listVaultAgentTools,
} from '@/shared/lib/llm-connection/tauri-vault-agent-tools';

import { writeTouchedPaths } from './write-touched-paths';

/**
 * The API-key agent's conversation. Its tools are the bundled MCP server's, reached through the
 * installed app, so it reads and writes the vault as Claude Code and Codex do. A turn takes its
 * undo snapshot before the first round trip; a write then applies at once when the ACP chat's
 * write policy lets it, Ask before every write is off and the snapshot was taken. Any other write
 * waits on one card at the end of the turn, which shows the exact text the person decides on.
 */

/**
 * This conversation's progress in the header's subtitle slot. Both numbers are always shown, so
 * only the digits change and the layout does not jump.
 */
export interface AgentSessionSummary {
  concepts: number;
  relations: number;
}

interface VaultAgentNotices {
  roundCap: string;
  noToolCall: (args: { round: number; cap: number }) => string;
  aborted: string;
  networkFailed: string;
  timedOut: string;
  rateLimited: string;
  rejected: string;
  auditBlocked: string;
  cloudModel: string;
  cloudModelUnconfirmed: string;
  providerRefused: string;
  failed: string;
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
  const toolsRef = useRef<Promise<McpTool[] | null> | null>(null);
  // The undo store keys its restore points by conversation, and the app its tool server; Clear starts a new one.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  /** Why this conversation's writes have no undo, when the snapshot could not be taken. */
  const [undoUnavailable, setUndoUnavailable] = useState<string | null>(null);
  const resourceKey = JSON.stringify([args.vaultPath, args.provider, args.localEndpoint?.model, args.localEndpoint?.baseUrl]);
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

  const tools = useCallback(() => {
    toolsRef.current ??= listVaultAgentTools().catch(() => null);
    return toolsRef.current;
  }, []);

  const sendTurn = useCallback(
    async (text: string, { construction = false }: { construction?: boolean } = {}) => {
      const provider = args.provider;
      const vaultPath = args.vaultPath;
      // Build from code is a long run of writes: a local runner skips the read-only audit's
      // forced reads, and every provider gets more rounds.
      const adapter = provider ? resolveProviderAdapter(provider, { construction }) : null;
      // A restored path alone has no vault to send to; the execution path re-checks what the UI gate
      // already shows.
      if (!provider || !vaultPath || !adapter || abortRef.current || applyLockRef.current) return;
      const capturedResource = resourceKey;
      const generation = generationRef.current;

      // A card from the last turn that was never answered is answered now: nothing.
      setApproval((current) => (current && current.status === 'pending' ? { ...current, status: 'cancelled' } : current));

      // The frame it was pressed in — it does not wait for the network.
      const turn = startTurn({ text, screenContext: args.screenContext });
      setTurns((current) => [...current, turn]);
      setRunning(true);
      setElapsedSeconds(0);
      setRunStartedAt(Date.now());

      const controller = new AbortController();
      abortRef.current = controller;
      const active = () => !controller.signal.aborted && abortRef.current === controller && resourceRef.current === capturedResource && generationRef.current === generation;
      const undoTaken = { value: false };
      let executor: ReturnType<typeof createMcpToolExecutor> | null = null;
      let reason: AgentToolApproval['reason'] = 'policy';

      // Everything below runs in try/finally: `runTurn` reaches the network and the app's bridge,
      // any of which can reject, and a skipped reset would leave the panel "running" forever.
      try {
        const catalog = await tools();
        if (!catalog) throw new Error('desktop_bridge_unavailable');
        // The snapshot comes before the model hears the request: a write without a card needs it.
        // The MCP server writes, not the app's write commands, so a write through the app during
        // the turn stays the person's (`writesThroughApp` off, as for a coding agent).
        if (isAgentUndoAvailable()) {
          const begun = await beginUndoTurn(vaultPath, conversationId);
          undoTaken.value = begun.ready;
          setUndoUnavailable(begun.ready ? null : begun.reason);
        }
        if (!active()) return;
        const askEveryWrite = readAskBeforeEveryWrite();
        executor = createMcpToolExecutor({
          tools: catalog,
          async call(name, toolArgs) {
            if (!active()) throw new Error('turn_cancelled');
            const reply = await callVaultAgentTool({ vaultPath, conversationId, name, arguments: toolArgs, agent: provider });
            if (!reply) throw new Error('desktop_bridge_unavailable');
            return reply;
          },
          async appliesWithoutCard(name, toolArgs) {
            if (askEveryWrite) { reason = 'ask-every-write'; return false; }
            if (!isUndoReady(conversationId)) { reason = 'undo-not-ready'; return false; }
            if (!atlasWriteAppliesWithoutCard(name, toolArgs, vaultPath)) return false;
            // Only files the store copies apply unasked; it decides by its own walk rules.
            const paths = writeTouchedPaths(name, toolArgs);
            return paths !== null && await isTrackedByUndo(vaultPath, paths);
          },
          mayPreview: (_name, toolArgs) => bindsOpenedFolder(toolArgs, vaultPath),
          mayRead: (_name, toolArgs) => atlasReadStaysInOpenedFolders(toolArgs, vaultPath),
          beforeWrite() { noteUndoToolStarted(conversationId); },
          onWriteSent(name, toolArgs, reply) {
            closeUndoGroup(conversationId);
            if (!reply.isError) addToSummary(countWrite(name, toolArgs));
          },
        });
        const result = await runTurn(
          {
            adapter,
            tools: agentToolsFrom(catalog),
            ...(construction ? { roundCap: CONSTRUCTION_ROUND_CAP } : {}),
            system: systemPrompt,
            // The address path has no default model — only that computer knows what is
            // installed on it. The name the user chose in settings arrives here.
            model: args.localEndpoint?.model || adapter.defaultModel,
            notices: args.notices,
            execute: executor.execute,
            async send({ body, scope, question, model }) {
              if (!active()) throw new Error('turn_cancelled');
              const echo = await llmChat({
                signal: controller.signal,
                provider,
                vaultPath,
                model,
                question,
                body,
                scope,
                baseUrl: args.localEndpoint?.baseUrl ?? null,
              });
              if (!echo) throw new Error('desktop_bridge_unavailable');
              return echo;
            },
          },
          turn,
          {
            signal: controller.signal,
            onProgress: (next) => {
              if (active()) setTurns((current) => current.map((existing) => (existing.id === next.id ? next : existing)));
            },
          },
        );
        setTurns((current) => current.map((existing) => (existing.id === result.turn.id ? result.turn : existing)));
        if (active() && executor.waiting.length > 0) {
          approvalSequence += 1;
          setApproval({ id: `approval-${approvalSequence}`, status: 'pending', calls: [...executor.waiting], reason });
        }
      } catch (error) {
        const cancelled = controller.signal.aborted || resourceRef.current !== capturedResource || generationRef.current !== generation;
        if (!cancelled) console.error('[vault-agent] turn failed', error);
        setTurns((current) =>
          current.map((existing) =>
            existing.id === turn.id
              ? {
                  ...existing,
                  status: cancelled ? 'aborted' : 'failed',
                  events: [
                    ...existing.events,
                    { kind: 'notice', code: cancelled ? 'aborted' : 'failed', text: cancelled ? args.notices.aborted : args.notices.failed },
                  ],
                }
              : existing,
          ),
        );
      } finally {
        if (undoTaken.value) await endUndoTurn(conversationId).catch(() => undefined);
        if (abortRef.current === controller) {
          setRunning(false);
          setElapsedSeconds(null);
          setRunStartedAt(null);
          abortRef.current = null;
        }
      }
      // The folder watch follows too; this makes the map current before the next question.
      if (executor && executor.writesSent > 0) void vault.refresh();
    },
    [args, systemPrompt, resourceKey, conversationId, tools, addToSummary, vault],
  );
  const send = useCallback((text: string) => sendTurn(text), [sendTurn]);
  /** Build from code: one fixed request, run as an ordinary turn through the bridge. */
  const buildFromCode = useCallback((request: string) => sendTurn(request, { construction: true }), [sendTurn]);

  /** Sends the card's calls, in order, exactly as shown, as one undo turn of their own. */
  const apply = useCallback(async () => {
    const vaultPath = args.vaultPath;
    const provider = args.provider;
    if (!approval || approval.status !== 'pending' || !vaultPath || !provider || applyLockRef.current || abortRef.current) return;
    applyLockRef.current = true;
    const current = approval;
    setApproval({ ...current, status: 'applying' });
    let undoTaken = false;
    const failures: { id: string; text: string }[] = [];
    try {
      if (isAgentUndoAvailable()) {
        // The person chose to apply, so a snapshot that cannot be taken still applies and says why.
        const begun = await beginUndoTurn(vaultPath, conversationId);
        undoTaken = begun.ready;
        setUndoUnavailable(begun.ready ? null : begun.reason);
      }
      for (const call of current.calls) {
        noteUndoToolStarted(conversationId);
        const reply = await callVaultAgentTool({ vaultPath, conversationId, name: call.name, arguments: call.args, agent: provider })
          .catch((error: unknown) => ({ text: llmChatErrorMessage(error), isError: true }));
        closeUndoGroup(conversationId);
        if (!reply || reply.isError) failures.push({ id: call.id, text: reply?.text ?? 'desktop_bridge_unavailable' });
        else addToSummary(countWrite(call.name, call.args));
      }
    } finally {
      if (undoTaken) await endUndoTurn(conversationId).catch(() => undefined);
      applyLockRef.current = false;
      setApproval((latest) => latest?.id === current.id
        ? { ...latest, status: failures.length > 0 ? 'failed' : 'applied', ...(failures.length > 0 ? { failures } : {}) }
        : latest);
      void vault.refresh();
    }
  }, [approval, args.vaultPath, args.provider, conversationId, addToSummary, vault]);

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
    errorMessage: llmChatErrorMessage,
  };
}
