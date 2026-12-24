import { useTranslations } from 'use-intl';
import { useToast } from '@/shared/ui';
import { restoreConstellation, type SavedConstellation, type useSavedConstellations } from './use-saved-constellations';

/** Deletes a set at one press and offers Undo in the notice, as a deleted concept does. A failure is the caller's to say. */
export function useConceptSetRemoval(
  handle: FileSystemDirectoryHandle | null,
  deleteConstellation: ReturnType<typeof useSavedConstellations>['deleteConstellation'],
) {
  const t = useTranslations('constellations');
  const toast = useToast();
  return async ({ folder: { id, name } }: SavedConstellation) => {
    if (!handle) throw new Error('No folder is open.');
    const removed = await deleteConstellation(id);
    if (!removed) return;
    const offer = `concept-set:${id}`;
    const undo = async () => {
      try {
        await restoreConstellation(handle, removed);
        toast.show(t('undone', { name }), 'success', undefined, { offer });
      } catch {
        toast.show(t('undoFailed', { name }), 'error', undefined, { offer });
      }
    };
    toast.show(t('deleted', { name }), 'success', { label: t('undo'), onClick: () => void undo(), undoes: true }, { offer });
  };
}
