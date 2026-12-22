import { readStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

import { vaultScopeKey } from './vault-scope-key';

const DRAFT_STORAGE_PREFIX = 'ontology-atlas:docs-vault-editor-draft:';

/**
 * The draft key carries the vault: same-named files in different folders would share drafts and a
 * save could write one folder's draft over another's file. Slug-only keys are never read back.
 */
export function draftStorageKey(vaultScope: string, slug: string): string {
  return `${DRAFT_STORAGE_PREFIX}${vaultScope}:${slug}`;
}

/** Open editors with text their file does not hold: a draft is stored only after a pause, and never in a full storage. */
const typing = new Set<string>();

/** Says an open editor holds text its file does not; the returned call ends that. */
export function holdEditorText(vaultScope: string, slug: string): () => void {
  const key = draftStorageKey(vaultScope, slug);
  typing.add(key);
  return () => void typing.delete(key);
}

/**
 * Whether the document editor holds words for the file at `path` that the file does not. Whatever
 * takes a file away again asks this beside the file's own text: the words would go with it.
 * `folder` is the folder's path, or its name on disk.
 */
export function editorHoldsText(folder: string, path: string): boolean {
  const handleName = folder.split(/[\\/]+/).filter(Boolean).at(-1);
  const key = draftStorageKey(vaultScopeKey({ isLocalLoaded: true, handleName }), path.replace(/\.md$/u, ''));
  return typing.has(key) || readStoredText(key) !== null;
}
