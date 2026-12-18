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

  useEffect(() => {
    let cancelled = false;

    if (!slug) {
      window.queueMicrotask(() => {
        if (!cancelled) setResolved(null);
      });
      return () => {
        cancelled = true;
      };
    }

    const doc = projectNoteOfManifest(vault.manifest, slug)?.doc;
    const fh = doc ? vault.fileHandles.get(doc.slug) : null;
    if (!fh) {
      window.queueMicrotask(() => {
        if (!cancelled) setResolved({ slug, body: null });
      });
      return () => {
        cancelled = true;
      };
    }
    fh.getFile()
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
  }, [slug, vault.manifest, vault.fileHandles]);

  const current = resolved && resolved.slug === slug ? resolved : null;
  return { body: current ? current.body : null, settled: slug === null || current !== null };
}
