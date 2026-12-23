import { useCallback, useMemo, useState } from 'react';
import { useLocalVaultState } from '@/entities/vault-session';
import { keepEditorMode, wasLeftWriting } from '@/widgets/docs-vault';
import { vaultImageUrl } from '@/shared/lib/library/vault-image-url';
import { readStrictUtf8Text } from '@/shared/lib/vault-folder/strict-utf8-text';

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
  vaultScope,
}: {
  isLocalSourceLoaded: boolean;
  selectedSlug: string | null;
  vaultScope: string;
}) {
  const localVault = useLocalVaultState('example', 'fileHandles', 'imageHandles');
  const [editing, setEditingNow] = useState(false);
  /** A document made by hand a moment ago: it opens in the editor, since the person came to write it. */
  const [writeOnOpen, setWriteOnOpen] = useState<string | null>(null);
  /*
   * Opening another document, or losing write access, ends the edit; adjusted during render, so the
   * editor never paints over the next document. One left in the editor with words not saved opens in
   * it again, unless the address asks for a heading of the page.
   */
  const [editScope, setEditScope] = useState<{ selectedSlug: string | null; isLocalSourceLoaded: boolean; vaultScope: string } | null>(null);
  if (editScope?.selectedSlug !== selectedSlug || editScope.isLocalSourceLoaded !== isLocalSourceLoaded || editScope.vaultScope !== vaultScope) {
    setEditScope({ selectedSlug, isLocalSourceLoaded, vaultScope });
    const opensToWrite = selectedSlug !== null && isLocalSourceLoaded && !localVault.example &&
      (writeOnOpen === selectedSlug || (window.location.hash === '' && wasLeftWriting(vaultScope, selectedSlug)));
    setEditingNow(opensToWrite);
    if (writeOnOpen === selectedSlug) {
      if (opensToWrite && selectedSlug !== null) keepEditorMode(vaultScope, selectedSlug, true);
      setWriteOnOpen(null);
    }
  }
  const setEditing = useCallback((next: boolean) => {
    if (selectedSlug !== null) keepEditorMode(vaultScope, selectedSlug, next);
    setEditingNow(next);
  }, [selectedSlug, vaultScope]);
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

  // The bundled example reads like a folder but takes no write: every edit control stands down.
  const canEditCurrent = isLocalSourceLoaded && !localVault.example;
  const editResolver = useMemo<
    ((slug: string) => Promise<string>) | undefined
  >(() => {
    if (!canEditCurrent) return undefined;
    // The editor saves the whole file, so it starts only from text that is the file's bytes.
    const handles = localVault.fileHandles;
    return async (slug: string) => {
      const fh = handles.get(slug);
      if (!fh) throw new Error(`Local vault: no file handle for "${slug}"`);
      return readStrictUtf8Text(await fh.getFile(), `${slug}.md`);
    };
  }, [canEditCurrent, localVault.fileHandles]);
  return { getDocContent, resolveImage, canEditCurrent, example: localVault.example, editResolver, editing, setEditing, setWriteOnOpen };
}
