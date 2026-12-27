import type { TalkEvent } from '@/features/agent-talk';
import { allUndone, NOT_LISTED, undoGroups } from '@/features/agent-undo';
import {
  announceUndoChanges,
  isAgentUndoAvailable,
  readUndoChanges,
  subscribeToUndoChanges,
  type UndoChangedGroup,
  type UndoConversationChanges,
  type UndoHeldBack,
} from '@/shared/lib/agent-undo';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { deadline } from '@/shared/lib/scheduling/delays';

/** The store scans the folder to close a turn; past this the groups are read as they stand. */
export const UNDO_CLOSE_LIMIT_MS = 10_000;

const NO_UNDO: ReadonlySet<string> = new Set(['undo-unavailable', 'talk-no-undo']);
/** Whether the turn said it has no undo behind it. */
const saysNoUndo = (events: readonly TalkEvent[]) => events.some((event) => event.kind === 'notice' && NO_UNDO.has(event.text));

/**
 * Resolves once the store has recorded what the turn wrote: true, or false for a turn without an
 * undo. The turn's end is told before that record closes, so this must be called while the end is
 * being told: a later call could miss the announcement.
 */
export function undoRecordClosed(conversationId: string, events: readonly TalkEvent[]): Promise<boolean> {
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

/** Puts back the turn's own groups; null once all of them are back. `someBefore`: an earlier press put some back. */
export async function undoTurnGroups(rootPath: string, conversationId: string, groups: readonly string[], someBefore: boolean): Promise<TurnUndoStop | null> {
  const { changes, refused, outdated, error } = await undoGroups(rootPath, conversationId, groups);
  // The conversation's own list of changes reads again, whichever screen pressed.
  announceUndoChanges(conversationId);
  const some = changes === null ? someBefore : groups.some((id) => allUndone(changes, [id]));
  const held = refused[0];
  if (held) return { refused: held.files[0]?.reason ?? 'edited', file: held.files[0]?.path ?? null, some };
  if (error) return { failed: failureCodeOf(error.thrown) ?? 'store-unavailable', some };
  return outdated.length > 0 ? { failed: NOT_LISTED, some } : null;
}
