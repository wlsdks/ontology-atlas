import { useMemo } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { vaultImageUrl } from '@/shared/lib/library/vault-image-url';

/** How `DocsVaultViewer` reads the open folder's documents and pictures; `getDocContent` is absent until its files have arrived. */
export function useNoteReading(): {
  getDocContent: ((slug: string) => Promise<string>) | undefined;
  resolveImage: (path: string) => Promise<string | null>;
} {
  const { fileHandles, imageHandles } = useLocalVaultState('fileHandles', 'imageHandles');
  const getDocContent = useMemo(() => {
    if (fileHandles.size === 0) return undefined;
    return async (slug: string) => {
      const handle = fileHandles.get(slug);
      if (!handle) throw new Error(`Local vault: no file handle for "${slug}"`);
      return (await handle.getFile()).text();
    };
  }, [fileHandles]);
  const resolveImage = useMemo(() => async (path: string) => {
    const handle = imageHandles.get(path);
    return handle ? vaultImageUrl(await handle.getFile()) : null;
  }, [imageHandles]);
  return { getDocContent, resolveImage };
}
