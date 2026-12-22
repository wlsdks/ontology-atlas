import type { AcpEvent } from '@/features/acp-session';
import { heldByEditor } from '@/features/agent-undo';
import {
  announceUndoChanges,
  isAgentUndoAvailable,
  readUndoChanges,
  subscribeToUndoChanges,
  undoAgentChanges,
  type UndoChangedGroup,
  type UndoConversationChanges,
  type UndoHeldBack,
} from '@/shared/lib/agent-undo';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { deadline } from '@/shared/lib/scheduling/delays';

/** The store scans the folder to close a turn; past this the groups are read as they stand. */
export const UNDO_CLOSE_LIMIT_MS = 10_000;

/** Whether the turn said it has no undo behind it. */
const saysNoUndo = (events: readonly AcpEvent[]) => events.some((event) => event.kind === 'notice' && event.text === 'undo-unavailable');

/**
 * Resolves once the store has recorded what the turn wrote: true, or false for a turn without an
 * undo. The turn's end is told before that record closes, so this must be called while the end is
 * being told: a later call could miss the announcement.
 */
export function undoRecordClosed(conversationId: string, events: readonly AcpEvent[]): Promise<boolean> {
  if (!isAgentUndoAvailable() || saysNoUndo(events)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const settle = () => {
      unsubscribe();
      cancel();
      resolve(true);
    };
    const unsubscribe = subscribeToUndoChanges((moved) => {
      if (moved === conversationId) settle();
    });
    const cancel = deadline(settle, UNDO_CLOSE_LIMIT_MS);
  });
}

/** Null when the list cannot be read: the turn then says it has no undo. */
export function readTurnChanges(rootPath: string, conversationId: string): Promise<UndoConversationChanges | null> {
  // eslint-disable-next-line no-restricted-syntax -- the turn carries it as `undoable: false`, which the screen words
  return readUndoChanges(rootPath, conversationId).catch(() => null);
}

/**
 * The write groups one turn added, oldest first; null when they cannot be told apart. An earlier
 * turn whose record never closed joins the list when the next one starts. It carries its own,
 * lower, turn number, so only the newest turn's groups count, and none when `wroteByTools` is
 * false: that late record may then be all there is.
 */
export function groupsOfTurn(
  before: UndoConversationChanges | null,
  after: UndoConversationChanges | null,
  wroteByTools: boolean,
): readonly UndoChangedGroup[] | null {
  if (!before || !after) return null;
  if (before.unrecorded && !wroteByTools) return [];
  const known = new Set(before.groups.map((group) => group.id));
  const added = after.groups.filter((group) => !known.has(group.id));
  const newest = Math.max(...added.map((group) => group.turn));
  return added.filter((group) => group.turn === newest);
}

/** Why an undo stopped short; `some`: earlier groups of the turn were already put back. */
export type TurnUndoStop = { refused: UndoHeldBack; file: string | null; some: boolean } | { failed: string; some: boolean };

/** Whether every one of these groups is already back. */
export function allUndone(changes: UndoConversationChanges | null, groups: readonly string[]): boolean {
  if (!changes || groups.length === 0) return false;
  const back = new Set(changes.groups.filter((group) => group.undone && !group.undoUnfinished).map((group) => group.id));
  return groups.every((id) => back.has(id));
}

/**
 * Puts back the turn's own groups, newest first, each by its id: undoing with no id would take
 * back every turn of the conversation. It stops at the first group held back, and passes over the
 * groups an earlier press put back. Null once all of them are back.
 */
export async function undoTurnGroups(rootPath: string, conversationId: string, groups: readonly string[], someBefore: boolean): Promise<TurnUndoStop | null> {
  let changes: UndoConversationChanges | null = null;
  const some = () => (changes === null ? someBefore : groups.some((id) => allUndone(changes, [id])));
  try {
    changes = await readUndoChanges(rootPath, conversationId);
    for (const id of groups.toReversed()) {
      if (allUndone(changes, [id])) continue;
      let held = heldByEditor(rootPath, changes, id)[0];
      if (!held) {
        const outcome = await undoAgentChanges(rootPath, conversationId, id);
        changes = outcome.changes;
        held = outcome.refused[0];
      }
      if (held) return { refused: held.files[0]?.reason ?? 'edited', file: held.files[0]?.path ?? null, some: some() };
    }
    return null;
  } catch (error) {
    return { failed: failureCodeOf(error) ?? 'store-unavailable', some: some() };
  } finally {
    // The conversation's own list of changes reads again, whichever screen pressed.
    announceUndoChanges(conversationId);
  }
}
