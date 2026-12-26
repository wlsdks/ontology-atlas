import { documentsWithUnsavedText } from '@/entities/docs-vault';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { readUndoChanges, undoAgentChanges, type UndoConversationChanges, type UndoOutcome } from '@/shared/lib/agent-undo';

/** How an undo of several groups ended. `changes` is the list as it stands, also after a stop. */
export interface GroupsUndone {
  changes: UndoConversationChanges | null;
  /** Every group held back, newest first; the others went back. */
  refused: UndoOutcome['refused'];
  /** Ids that name nothing any more, so nothing was put back for them: a text they stood for is another now. */
  outdated: readonly string[];
  /** What stopped it, when it was no refusal. */
  error: { thrown: unknown } | null;
}

/** Whether every one of these groups is already back. */
export function allUndone(changes: UndoConversationChanges | null, groups: readonly string[]): boolean {
  if (!changes || groups.length === 0) return false;
  const back = new Set([...changes.groups.filter((group) => group.undone && !group.undoUnfinished), ...changes.cannotTell.filter((file) => file.undone)].map(({ id }) => id));
  return groups.every((id) => back.has(id));
}

/**
 * Puts back these groups, listed oldest first, newest first and each by its id: undoing with no id
 * would take back every request of the conversation. A group held back is passed over, since each is
 * judged by its own files as they stand, and so are the groups an earlier press put back and the ids
 * of a list that has changed since.
 */
export async function undoGroups(rootPath: string, conversationId: string, groups: readonly string[]): Promise<GroupsUndone> {
  let changes: UndoConversationChanges | null = null;
  const refused: UndoOutcome['refused'] = [];
  const outdated: string[] = [];
  try {
    changes = await readUndoChanges(rootPath, conversationId);
    for (const id of groups.toReversed()) {
      if (allUndone(changes, [id])) continue;
      const outcome = await undoListed(rootPath, conversationId, id);
      if (outcome === null) {
        outdated.push(id);
        continue;
      }
      changes = outcome.changes;
      refused.push(...outcome.refused);
    }
    return { changes, refused, outdated, error: null };
  } catch (thrown) {
    return { changes, refused, outdated, error: { thrown } };
  }
}

/** The store's code for an id that is not in its list. */
export const NOT_LISTED = 'unknown-group';

/** `null` where the list has no such id any more. */
async function undoListed(rootPath: string, conversationId: string, id: string): Promise<UndoOutcome | null> {
  try {
    return await undoAgentChanges(rootPath, conversationId, id, documentsWithUnsavedText(rootPath));
  } catch (thrown) {
    if (failureCodeOf(thrown) === NOT_LISTED) return null;
    throw thrown;
  }
}
