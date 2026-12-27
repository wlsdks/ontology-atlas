import { beginUndoTurn, endUndoTurn, isAgentUndoAvailable, isUndoReady } from '@/shared/lib/agent-undo';
import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

import { nextEventId, type TalkEvent } from '../conversation/talk-events';
import type { TalkTurnStart } from './talk-turn';
/** Tool kinds that change no file. `think` is not one: Claude Code's subagents run, and write, under it. */
export const READING_TOOL_KINDS: ReadonlySet<string> = new Set(['read', 'search', 'fetch', 'switch_mode']);
/** What closes the write window of a turn whose snapshot was refused, by session: with no undo behind it, its writes are still our agent's and not an outside change. */
const writesWithoutUndo = new Map<string, () => void>();

/** Whether the turn takes a snapshot: it works in a folder, inside the installed app. */
export function turnTakesUndo(start: TalkTurnStart): boolean {
  return start.vaultRoot !== null && isAgentUndoAvailable();
}

/**
 * Takes the snapshot before the agent hears the prompt: the client offers agents no file channel,
 * so a turn's first write passes no point where the app could act. The session id is the
 * conversation. A turn without undo says why, and its writes ask (`isUndoReady`); the answer is
 * whether it said so, and the snapshot the turn must end.
 */
export async function startTurnUndo(
  start: TalkTurnStart,
  isCurrent: () => boolean,
  push: (event: TalkEvent) => void,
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
