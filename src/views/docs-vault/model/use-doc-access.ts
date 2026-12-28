import { useMemo } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import { readWholeNotes, useDocumentEditing, useNoteReading } from '@/widgets/docs-vault';

export function useDocAccess({
  isLocalSourceLoaded,
  selectedSlug,
  selectedIsGone,
  vaultScope,
}: {
  isLocalSourceLoaded: boolean;
  selectedSlug: string | null;
  selectedIsGone: boolean;
  vaultScope: string;
}) {
  const localVault = useLocalVaultState('example', 'fileHandles');
  // The bundled example reads like a folder but takes no write: every edit control stands down.
  const canEditCurrent = isLocalSourceLoaded && !localVault.example;
  const { editing, setEditing, openAtLine, setWriteOnOpen } = useDocumentEditing({ vaultScope, slug: selectedSlug, isGone: selectedIsGone, canEdit: canEditCurrent });
  const { getDocContent, resolveImage } = useNoteReading();
  const editResolver = useMemo<
    ((slug: string) => Promise<string>) | undefined
  >(() => {
    if (!canEditCurrent) return undefined;
    return readWholeNotes(localVault.fileHandles);
  }, [canEditCurrent, localVault.fileHandles]);
  return { getDocContent, resolveImage, canEditCurrent, example: localVault.example, editResolver, editing, setEditing, openAtLine, setWriteOnOpen };
}
