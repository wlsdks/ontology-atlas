import { editorHoldsText } from '@/entities/docs-vault';
import type { UndoConversationChanges, UndoOutcome } from '@/shared/lib/agent-undo';

/**
 * The writes an undo of `groupId` (`null` for all of them) must leave alone: each made a file the
 * document editor holds unsaved words for. The store compares files only, so it would take the file
 * away, and those words with it.
 */
export function heldByEditor(rootPath: string, changes: UndoConversationChanges | null, groupId: string | null): UndoOutcome['refused'] {
  return (changes?.groups ?? [])
    .filter((group) => !group.undone && (groupId === null || group.id === groupId))
    .flatMap(({ id, files }) => {
      const held = files.filter((file) => file.change === 'created' && editorHoldsText(rootPath, file.path));
      return held.length > 0 ? [{ id, files: held.map(({ path }) => ({ path, reason: 'edited' as const })) }] : [];
    });
}
