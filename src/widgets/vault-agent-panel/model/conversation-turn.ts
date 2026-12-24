import {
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
  noteAppKeptUndoTurn,
  noteUndoToolSettled,
  setAsideOthersChanges,
} from '@/shared/lib/agent-undo';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';
import { runAgentTurn } from '@/shared/lib/llm-connection/tauri-agent-turn';
import { applyHeldWrite } from '@/shared/lib/llm-connection/tauri-vault-agent-tools';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import { FINALIZE_TOOL, noteBuildStarted, noteFinalized } from './build-unfinished';
import { conversations, type AgentConnection, type AgentSessionSummary } from './conversation-store';
import { endsTurn, foldTurnEvent, redrawsAfter, type VaultAgentNotices } from './turn-events';

/**
 * Runs one turn of the built-in agent, and the card it may leave, against the conversation store.
 * Neither needs the page it was started on. The app runs the turn (`runAgentTurn`): it asks the
 * model, runs the bundled MCP server's tools, records every send, keeps the turn's undo and judges
 * each write; here its events are folded, and the setting Ask before every write is read when it
 * asks. A write that waits is on one card at the end of the turn, which shows the exact text the
 * person decides on.
 */

export interface TurnRequest {
  folder: string;
  connection: AgentConnection;
  text: string;
  /** Build from code: one fixed request, run as an ordinary turn with more rounds. */
  construction: boolean;
  system: string;
  screenContext: ScreenContextSnapshot;
  notices: VaultAgentNotices;
  readWrittenFolder: () => void;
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
function waitingCall(event: Extract<AgentTurnEvent, { kind: 'writeHeld' }>, files: string[] | null): WaitingToolCall {
  return { id: event.heldId, name: event.name, args: event.args as Record<string, unknown>, shown: event.shown, shownKind: event.shownKind, files };
}

/** Whether an applied finalize left the map finished: written now, or already as the server would write it. */
function isFinished(reply: { isError: boolean } | { rejected: string }): boolean {
  return 'rejected' in reply ? parseNativeError(reply.rejected).code === 'tools-wrote-nothing' : !reply.isError;
}

/** Takes the undo snapshot of a card's writes and says in the conversation when there is none; null leaves nothing to end. */
async function openUndo(folder: string, conversationId: string): Promise<string | null> {
  if (!isAgentUndoAvailable()) return null;
  // The MCP server writes, not the app's write commands, so a write through the app during
  // the turn stays the person's (`writesThroughApp` off, as for a coding agent).
  const begun = await beginUndoTurn(folder, conversationId);
  conversations.change(folder, conversationId, () => ({ undoUnavailable: begun.ready ? null : begun.reason }));
  return begun.ready ? begun.turnId : null;
}

async function closeUndo(conversationId: string, undoTurnId: string | null): Promise<void> {
  if (undoTurnId === null) return;
  await endUndoTurn(conversationId, undoTurnId).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
}

function addToSummary(folder: string, conversationId: string, added: AgentSessionSummary): void {
  if (added.concepts === 0 && added.relations === 0) return;
  conversations.change(folder, conversationId, ({ sessionSummary }) => ({
    sessionSummary: { concepts: sessionSummary.concepts + added.concepts, relations: sessionSummary.relations + added.relations },
  }));
}

export async function runTurn({ folder, connection, text, construction, system, screenContext, notices, readWrittenFolder }: TurnRequest): Promise<void> {
  const started = startTurn({ text, screenContext });
  const turn: AgentTurn = construction ? { ...started, construction: true } : started;
  // The frame it was pressed in: it does not wait for the network.
  const running = conversations.begin(folder, turn);
  if (!running) return;
  if (construction) noteBuildStarted(folder);
  const conversationId = conversations.read(folder).id;
  const active = () => !running.signal.aborted;
  // The turn as its events have built it so far; the screen shows it from the last redraw on.
  let folded = turn;
  // A turn of a conversation forgotten meanwhile is not found, so this draws nothing.
  const publish = (next: AgentTurn) => {
    conversations.change(folder, conversationId, ({ turns }) => ({ turns: turns.map((existing) => (existing.id === next.id ? next : existing)) }));
  };
  const undo = noteAppKeptUndoTurn(folder, conversationId);
  const held: WaitingToolCall[] = [];
  /** The writes the app may have sent and not answered yet, by call; a provider may use an id again in its next reply. */
  const writesOut = new Set<string>();
  let mayHaveWritten = false;
  const waitingFiles = new Map<string, string[] | null>();
  let reason: AgentToolApproval['reason'] = 'policy';

  // Everything below runs in try/finally: the turn reaches the app's bridge, which can reject,
  // and a skipped reset would leave the conversation "running" forever.
  try {
    // Switched on mid-turn, the next write asks; switched off, it waits for the next turn.
    let askEveryWrite = readAskBeforeEveryWrite();
    const ran = await runAgentTurn({
      signal: running.signal,
      turn: {
        conversationId,
        vaultPath: folder,
        provider: connection.provider,
        baseUrl: connection.localEndpoint?.baseUrl ?? null,
        // The address path has no default model: only that computer knows what is installed on it.
        model: connection.localEndpoint?.model ?? null,
        system,
        question: text,
        screenContextBlock: formatScreenContextBlock(screenContext),
        construction,
      },
      asksEveryWrite: () => (askEveryWrite ||= readAskBeforeEveryWrite()),
      onEvent(event) {
        folded = foldTurnEvent(folded, event, notices);
        switch (event.kind) {
          case 'undoOpened':
            undo.opened(event.unavailable === null);
            conversations.change(folder, conversationId, () => ({ undoUnavailable: event.unavailable }));
            // The model hears the question from here on.
            if (!active()) return;
            folded = { ...folded, status: 'running' };
            publish(folded);
            return;
          case 'toolCall':
            askEveryWrite ||= readAskBeforeEveryWrite();
            if (event.gate === 'write') writesOut.add(event.callId);
            waitingFiles.delete(event.callId);
            break;
          case 'writeWaits':
            writesOut.delete(event.callId);
            waitingFiles.set(event.callId, event.files);
            if (event.because !== 'policy') reason = event.because;
            break;
          case 'writeHeld':
            held.push(waitingCall(event, waitingFiles.get(event.callId) ?? null));
            break;
          case 'toolResult':
            if (writesOut.delete(event.callId)) {
              mayHaveWritten = true;
              if (event.applied && event.outcome !== 'error') addToSummary(folder, conversationId, countWrite(event.name, event.args as Record<string, unknown>));
            }
            if (event.name === FINALIZE_TOOL && event.outcome === 'ok') noteFinalized(folder);
        }
        // A turn's words and totals are drawn with the tool row that follows them, as they always were.
        if (redrawsAfter(event) && (endsTurn(event) || active())) publish(folded);
      },
    });
    if (!ran) throw new Error('desktop_bridge_unavailable');
    if (active() && held.length > 0) {
      approvalSequence += 1;
      const approval: AgentToolApproval = { id: `approval-${approvalSequence}`, status: 'pending', calls: held, reason };
      conversations.change(folder, conversationId, () => ({ approval }));
    }
  } catch (error) {
    const cancelled = !active();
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
          ? { kind: 'notice', code: 'aborted', text: notices.aborted }
          : { kind: 'notice', code: 'failed', text: rejection ? `${notices.failed} (${rejection})` : notices.failed },
      ],
    });
  } finally {
    undo.ended();
    conversations.end(folder, running);
  }
  // The folder watch follows too; this makes the map current before the next question.
  if (mayHaveWritten || writesOut.size > 0) readWrittenFolder();
}

/** Sends the card's writes, in order, exactly as the app held them, as one undo turn of their own. */
export async function applyCard({ folder, connection, readWrittenFolder }: Pick<TurnRequest, 'folder' | 'connection' | 'readWrittenFolder'>): Promise<void> {
  const card = conversations.beginApply(folder);
  if (!card) return;
  const conversationId = conversations.read(folder).id;
  let undoTurnId: string | null = null;
  const failures: NonNullable<AgentToolApproval['failures']> = [];
  try {
    // The person chose to apply, so a snapshot that cannot be taken still applies and says why.
    undoTurnId = await openUndo(folder, conversationId);
    for (const call of card.calls) {
      await setAsideOthersChanges(conversationId, call.id);
      const reply = await applyHeldWrite({ vaultPath: folder, conversationId, heldId: call.id, agent: connection.provider })
        .catch((error: unknown) => {
          console.error('[vault-agent] apply failed', error);
          return { rejected: parseNativeError(error).raw };
        });
      noteUndoToolSettled(conversationId, call.id, true);
      closeUndoGroup(conversationId);
      if (!reply) failures.push({ id: call.id, text: 'desktop_bridge_unavailable', from: 'app' });
      else if ('rejected' in reply) failures.push({ id: call.id, text: reply.rejected, from: 'app' });
      else if (reply.isError) failures.push({ id: call.id, text: reply.text, from: 'tool' });
      else addToSummary(folder, conversationId, countWrite(call.name, call.args));
      if (call.name === FINALIZE_TOOL && reply && isFinished(reply)) noteFinalized(folder);
    }
  } finally {
    await closeUndo(conversationId, undoTurnId);
    conversations.endApply(folder, card, failures);
    readWrittenFolder();
  }
}
