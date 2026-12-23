import { storedTextKeys } from '@/shared/lib/preferences/preference-storage/browser-storage';

export const DRAFT_STORAGE_PREFIX = 'ontology-atlas:docs-vault-editor-draft:';

/**
 * Whose drafts these are: the folder's full path, composed, since a disk may spell a Korean name in
 * parts. Two folders of one name are two folders: a shared scope would save one project's words into
 * the other's file. `null` while no folder is open.
 */
export function documentDraftScope(folderPath: string | null): string {
  return `folder:${encodeURIComponent((folderPath ?? '').normalize('NFC').replace(/[\\/]+$/u, ''))}`;
}

/** `vaultScope` is a `documentDraftScope`; what older versions kept is `old-drafts.ts`'s. */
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
 * The documents of the folder at `folderPath` the editor holds words for that their files do not, by
 * slug, composed: a disk may spell a Korean name in parts where the editor has it whole.
 */
export function documentsWithUnsavedText(folderPath: string): string[] {
  const ofFolder = draftStorageKey(documentDraftScope(folderPath), '');
  const keys = new Set([...typing, ...storedTextKeys()].map((key) => key.normalize('NFC')));
  return [...keys].filter((key) => key.startsWith(ofFolder)).map((key) => key.slice(ofFolder.length));
}

/**
 * Whether the editor holds such words for the file at `path`. Whatever takes a file away again asks
 * this beside the file's own text: the words would go with it.
 */
export function editorHoldsText(folderPath: string, path: string): boolean {
  return documentsWithUnsavedText(folderPath).includes(path.replace(/\.md$/u, '').normalize('NFC'));
}

/** Whether any document's words wait as a stored draft, which outlives the app. */
export function hasStoredDrafts(): boolean {
  return storedTextKeys().some((key) => key.startsWith(DRAFT_STORAGE_PREFIX));
}

/** `text` as a text field holds it: every line ends in one line feed. A save puts the file's own endings back. */
export function inLineFeeds(text: string): string {
  return text.replaceAll('\r\n', '\n');
}
