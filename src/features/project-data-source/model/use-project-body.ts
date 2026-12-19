import { useEffect, useState } from 'react';
import { projectNoteOfManifest, useLocalVaultState } from '@/entities/vault-session';
import { readNoteText } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';

export interface UseProjectBodyState {
  body: string | null;
  settled: boolean;
}

export function useProjectBody(slug: string | null): UseProjectBodyState {
  const vault = useLocalVaultState('fileHandles', 'manifest');
  const [resolved, setResolved] = useState<{ slug: string; body: string | null } | null>(
    null,
  );

  const doc = slug ? projectNoteOfManifest(vault.manifest, slug)?.doc : undefined;
  const fileHandle = doc ? vault.fileHandles.get(doc.slug) ?? null : null;

  useEffect(() => {
    if (!slug || !fileHandle) return;
    let cancelled = false;
    fileHandle.getFile()
      .then((file) => file.text())
      .then(readNoteText)
      /* Display only: kept out of `Project.detail`, or the editor would save the body as frontmatter. */
      .then((note) => {
        if (!cancelled) setResolved({ slug, body: note.body.trim() || null });
      })
      .catch(() => {
        if (!cancelled) setResolved({ slug, body: null });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, fileHandle, vault.manifest]);

  // No project, or a project without a note, has no body to read: settled at once.
  if (!slug || !fileHandle) return { body: null, settled: true };
  const current = resolved && resolved.slug === slug ? resolved : null;
  return { body: current ? current.body : null, settled: current !== null };
}
