import { useMemo } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { heldFolderOf, useOpenFolderManifest, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { relatedNotesOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import type { RelatedNote, RelatedNoteReason } from '@/shared/lib/open-vault/tree-facts-protocol';
import { useHeldAnswer } from '@/shared/lib/open-vault/use-held-answer';

export interface RelatedDoc {
  doc: VaultDoc;
  /** Why the note is about the project, the surest reason first. */
  reasons: readonly RelatedNoteReason[];
}

const NONE: readonly RelatedDoc[] = [];

/** The notes Rust named, as the folder holds them now; one deleted since is left out. O(documents). */
function docsOf(notes: readonly RelatedNote[], docs: readonly VaultDoc[]): readonly RelatedDoc[] {
  if (notes.length === 0) return NONE;
  const asked = new Set<string>(notes.map((note) => note.slug));
  const bySlug = new Map(docs.filter((doc) => asked.has(doc.slug)).map((doc) => [doc.slug, doc]));
  return notes.flatMap(({ slug, reasons }) => {
    const doc = bySlug.get(slug);
    return doc ? [{ doc, reasons }] : [];
  });
}

/**
 * The open folder's notes about `project`, at most `limit`, picked and ordered by Rust. A save keeps
 * the rows shown until the folder's next revision is answered; another project starts with none, so
 * no row of the last one is ever read as its own.
 */
export function useRelatedDocs(
  project: { slug: string; name?: string; aliases?: readonly string[] } | null,
  limit: number,
): readonly RelatedDoc[] {
  const manifest = useOpenFolderManifest();
  const identity = heldFolderOf(manifest)?.identity ?? null;
  const scope = useVaultSessionIdentityScope();
  const input = project ? JSON.stringify([[project.slug, ...(project.aliases ?? [])], project.name ?? null, limit]) : null;
  const ask = useMemo(() => {
    if (input === null || identity === null) return null;
    const [names, title, most] = JSON.parse(input) as [string[], string | null, number];
    return () => relatedNotesOfOpenVault(identity, { names, title, limit: most });
  }, [input, identity]);
  const { held } = useHeldAnswer({ input, scope, ask });
  const notes = held?.status === 'answered' && held.input === input ? held.value : null;
  return useMemo(() => (notes ? docsOf(notes, manifest.docs) : NONE), [notes, manifest]);
}
