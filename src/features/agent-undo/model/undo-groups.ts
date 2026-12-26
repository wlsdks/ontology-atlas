import { documentsWithUnsavedText } from '@/entities/docs-vault';
import { readUndoChanges, undoAgentChanges, type UndoConversationChanges, type UndoOutcome } from '@/shared/lib/agent-undo';

/** How an undo of several groups ended. `changes` is the list as it stands, also after a stop. */
export interface GroupsUndone {
  changes: UndoConversationChanges | null;
  /** Every group held back, newest first; the others went back. */
  refused: UndoOutcome['refused'];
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
 * judged by its own files as they stand, and so are the groups an earlier press put back.
 */
export async function undoGroups(rootPath: string, conversationId: string, groups: readonly string[]): Promise<GroupsUndone> {
  let changes: UndoConversationChanges | null = null;
  const refused: UndoOutcome['refused'] = [];
  try {
    changes = await readUndoChanges(rootPath, conversationId);
    for (const id of groups.toReversed()) {
      if (allUndone(changes, [id])) continue;
      const outcome = await undoAgentChanges(rootPath, conversationId, id, documentsWithUnsavedText(rootPath));
      changes = outcome.changes;
      refused.push(...outcome.refused);
    }
    return { changes, refused, error: null };
  } catch (thrown) {
    return { changes, refused, error: { thrown } };
  }
}
