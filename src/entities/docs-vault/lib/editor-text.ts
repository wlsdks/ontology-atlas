import { storedTextKeys } from '@/shared/lib/preferences/preference-storage/browser-storage';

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
const holdListeners = new Set<() => void>();

function holdsChanged() {
  for (const listener of [...holdListeners]) listener();
}

export function subscribeEditorHolds(listener: () => void): () => void {
  holdListeners.add(listener);
  return () => void holdListeners.delete(listener);
}

/** Whether an editor open now holds words for this document; a stored draft alone does not count. */
export function isEditorHolding(vaultScope: string, slug: string): boolean {
  return typing.has(draftStorageKey(vaultScope, slug));
}

/** Says an open editor holds text its file does not; the returned call ends that. */
export function holdEditorText(vaultScope: string, slug: string): () => void {
  const key = draftStorageKey(vaultScope, slug);
  typing.add(key);
  holdsChanged();
  return () => {
    typing.delete(key);
    holdsChanged();
  };
}

/**
 * The documents of `folder` (its path, or its name on disk) the editor holds words for that their
 * files do not, by slug, composed: a disk may spell a Korean name in parts where the editor has it whole.
 */
export function documentsWithUnsavedText(folder: string): string[] {
  const handleName = folder.split(/[\\/]+/).filter(Boolean).at(-1);
  const ofFolder = draftStorageKey(vaultScopeKey({ isLocalLoaded: true, handleName }), '').normalize('NFC');
  const keys = new Set([...typing, ...storedTextKeys()].map((key) => key.normalize('NFC')));
  return [...keys].filter((key) => key.startsWith(ofFolder)).map((key) => key.slice(ofFolder.length));
}

/**
 * Whether the editor holds such words for the file at `path`. Whatever takes a file away again asks
 * this beside the file's own text: the words would go with it.
 */
export function editorHoldsText(folder: string, path: string): boolean {
  return documentsWithUnsavedText(folder).includes(path.replace(/\.md$/u, '').normalize('NFC'));
}

/** Whether any document's words wait as a stored draft, which outlives the app. */
export function hasStoredDrafts(): boolean {
  return storedTextKeys().some((key) => key.startsWith(DRAFT_STORAGE_PREFIX));
}
