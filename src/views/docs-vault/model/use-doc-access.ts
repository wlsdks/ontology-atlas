import { useMemo } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import { readWholeNotes, useDocumentEditing } from '@/widgets/docs-vault';
import { vaultImageUrl } from '@/shared/lib/library/vault-image-url';

function readVaultFileText(handles: Pick<Map<string, { getFile(): Promise<File> }>, 'get'>) {
  return async (slug: string) => {
    const fh = handles.get(slug);
    if (!fh) throw new Error(`Local vault: no file handle for "${slug}"`);
    const file = await fh.getFile();
    return file.text();
  };
}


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
  const localVault = useLocalVaultState('example', 'fileHandles', 'imageHandles');
  // The bundled example reads like a folder but takes no write: every edit control stands down.
  const canEditCurrent = isLocalSourceLoaded && !localVault.example;
  const { editing, setEditing, openAtLine, setWriteOnOpen } = useDocumentEditing({ vaultScope, slug: selectedSlug, isGone: selectedIsGone, canEdit: canEditCurrent });
  const getDocContent = useMemo<
    ((slug: string) => Promise<string>) | undefined
  >(() => {
    if (localVault.fileHandles.size === 0) return undefined;
    return readVaultFileText(localVault.fileHandles);
  }, [localVault.fileHandles]);

  const resolveImage = useMemo<
    ((path: string) => Promise<string | null>) | undefined
  >(() => {
    const handles = localVault.imageHandles;
    return async (path: string) => {
      const fh = handles.get(path);
      if (!fh) return null;
      return vaultImageUrl(await fh.getFile());
    };
  }, [localVault.imageHandles]);

  const editResolver = useMemo<
    ((slug: string) => Promise<string>) | undefined
  >(() => {
    if (!canEditCurrent) return undefined;
    return readWholeNotes(localVault.fileHandles);
  }, [canEditCurrent, localVault.fileHandles]);
  return { getDocContent, resolveImage, canEditCurrent, example: localVault.example, editResolver, editing, setEditing, openAtLine, setWriteOnOpen };
}
