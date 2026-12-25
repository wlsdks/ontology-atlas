import {
  beginUndoTurn,
  closeUndoGroup,
  endUndoTurn,
  isAgentUndoAvailable,
  isUndoReady,
  noteUndoToolSettled,
  noteUndoToolStarted,
  setAsideOthersChanges,
} from '@/shared/lib/agent-undo';
import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import type { AcpTurnStart } from './acp-turn';

const TERMINAL_TOOL_STATES = new Set(['completed', 'failed', 'cancelled']);
/** Tool kinds that change no file. `think` is not one: Claude Code's subagents run, and write, under it. */
export const READING_TOOL_KINDS: ReadonlySet<string> = new Set(['read', 'search', 'fetch', 'switch_mode']);
/** Sessions where a tool that may write settled since the last group closed. */
const unscannedWrites = new Set<string>();
/** What closes the write window of a turn whose snapshot was refused, by session: with no undo behind it, its writes are still our agent's and not an outside change. */
const writesWithoutUndo = new Map<string, () => void>();

/** Whether the turn takes a snapshot: it works in a folder, inside the installed app. */
export function turnTakesUndo(start: AcpTurnStart): boolean {
  return start.vaultRoot !== null && isAgentUndoAvailable();
}

/**
 * Takes the snapshot before the agent hears the prompt: the client offers agents no file channel,
 * so a turn's first write passes no point where the app could act. The ACP session id is the
 * conversation. A turn without undo says why, and its writes ask (`isUndoReady`); the answer is
 * whether it said so, and the snapshot the turn must end.
 */
export async function startTurnUndo(
  start: AcpTurnStart,
  isCurrent: () => boolean,
  push: (event: AcpEvent) => void,
): Promise<{ toldWhy: boolean; turnId: string | null }> {
  if (!start.vaultRoot) return { toldWhy: false, turnId: null };
  const undo = await beginUndoTurn(start.vaultRoot, start.sessionId);
  const turnId = undo.ready ? undo.turnId : null;
  if (!isCurrent()) {
    if (turnId !== null) void endUndoTurn(start.sessionId, turnId);
    return { toldWhy: false, turnId: null };
  }
  if (turnId === null) {
    writesWithoutUndo.get(start.sessionId)?.();
    writesWithoutUndo.set(start.sessionId, openAppWriteWindow(start.vaultRoot));
  }
  // The notice stands exactly when the write policy asks, since both read the same readiness.
  if (isUndoReady(start.sessionId)) return { toldWhy: false, turnId };
  push({ kind: 'notice', id: nextEventId(), text: 'undo-unavailable', detail: undo.ready ? 'store-unavailable' : undo.reason });
  return { toldWhy: true, turnId };
}

export function finishTurnUndo(sessionId: string, turnId: string | null, keepDiagnostic: (line: string) => void): void {
  unscannedWrites.delete(sessionId);
  writesWithoutUndo.get(sessionId)?.();
  writesWithoutUndo.delete(sessionId);
  if (turnId === null) return;
  void endUndoTurn(sessionId, turnId).catch((error) => {
    keepDiagnostic(`agent-undo: ${error instanceof Error ? error.message : String(error)}`);
  });
}

/** A tool row arrived: from now a change may be its write, also in a group being scanned. */
export function noteTurnUndoTool(sessionId: string | null, tool: { id: string; toolKind: string; status: string }): void {
  // A row that arrives finished says nothing of when its tool began, so its end counts it from the last scan.
  if (!sessionId || TERMINAL_TOOL_STATES.has(tool.status)) return;
  noteUndoToolStarted(sessionId, tool.id, !READING_TOOL_KINDS.has(tool.toolKind));
}

/** Runs before the app lets a tool go on, so an undo of its writes returns to what others saved until then. */
export async function beforeTurnWrite(sessionId: string, toolCallId: string | null, toolKind: string | null): Promise<void> {
  if (toolCallId === null || (toolKind !== null && READING_TOOL_KINDS.has(toolKind))) return;
  await setAsideOthersChanges(sessionId, toolCallId);
}

/**
 * A tool of the turn settled. Once no tool of the turn is still running and one that may write has
 * settled, what the files hold now is one write group: overlapping tools land in one group, which
 * an undo puts back together.
 */
export function settleTurnUndoTool(
  sessionId: string | null,
  events: readonly AcpEvent[],
  userEventId: string | undefined,
  toolCallId: string,
): void {
  if (!sessionId || !userEventId) return;
  const settled = events.findLast((event) => event.kind === 'tool' && event.id === toolCallId);
  noteUndoToolSettled(sessionId, toolCallId, settled?.kind !== 'tool' || !READING_TOOL_KINDS.has(settled.toolKind));
  const turnStart = events.findIndex((event) => event.kind === 'user' && event.id === userEventId);
  if (turnStart < 0) return;
  let stillRunning = false;
  for (let index = turnStart + 1; index < events.length; index += 1) {
    const event = events[index];
    if (event.kind !== 'tool') continue;
    if (event.id === toolCallId) {
      if (!READING_TOOL_KINDS.has(event.toolKind)) unscannedWrites.add(sessionId);
    } else if (!TERMINAL_TOOL_STATES.has(event.status)) stillRunning = true;
  }
  if (stillRunning || !unscannedWrites.delete(sessionId)) return;
  closeUndoGroup(sessionId);
}
