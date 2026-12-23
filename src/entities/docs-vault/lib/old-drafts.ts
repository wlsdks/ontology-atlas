import {
  readStoredText,
  removeStoredText,
  storedTextKeys,
} from '@/shared/lib/preferences/preference-storage/browser-storage';

import { parseEditorDraft, readEditorDraft, writeEditorDraft } from './editor-draft';
import { DRAFT_STORAGE_PREFIX, documentDraftScope, isEditorHolding } from './editor-text';

/** The folder being opened, and what decides whether drafts kept by a folder's name alone are its own. */
export interface OldDraftsOf {
  folderPath: string;
  /** The names its drafts may have been kept under. */
  names: readonly string[];
  /** Whether no other folder this app knows answers to one of those names. */
  isOnlyOneNamed: () => Promise<boolean>;
  /** The page's text now, or `null` when it cannot be read. */
  textOf: (slug: string) => Promise<string | null>;
}

const carrying = new Map<string, Promise<void>>();

/** Settles once the drafts older versions kept for this folder are where its editor looks. */
export function oldDraftsCarried(vaultScope: string): Promise<void> {
  return carrying.get(vaultScope) ?? Promise.resolve();
}

/**
 * Drafts used to be kept by the folder's name, which another folder may share. One is taken over only
 * when it was made from exactly the text its page holds here and no other known folder has the name;
 * any other stays in storage and is shown on no page.
 */
export function carryOldDrafts({ folderPath, names, isOnlyOneNamed, textOf }: OldDraftsOf): void {
  const scope = documentDraftScope(folderPath);
  const prefixes = [...new Set(names.map((name) => name.normalize('NFC')))].map((name) => `${DRAFT_STORAGE_PREFIX}local:${name}:`);
  const found = storedTextKeys().flatMap((key) => {
    const composed = key.normalize('NFC');
    const prefix = prefixes.find((start) => composed.startsWith(start));
    return prefix === undefined ? [] : [{ key, slug: composed.slice(prefix.length) }];
  });
  if (found.length === 0) return;
  const work = (async () => {
    if (!(await isOnlyOneNamed())) return;
    for (const { key, slug } of found) {
      const raw = readStoredText(key);
      const draft = raw === null ? null : parseEditorDraft(raw, slug);
      if (!draft || (await textOf(slug)) !== draft.diskContent) continue;
      if (readEditorDraft(scope, slug) !== null || isEditorHolding(scope, slug)) continue;
      writeEditorDraft(scope, draft);
      // A full storage refuses the second copy without a word; the first is then the only one.
      if (readEditorDraft(scope, slug)?.content === draft.content) removeStoredText(key);
    }
  })()
    // eslint-disable-next-line no-restricted-syntax -- a draft not carried over stays in storage, and the editor waiting for this opens
    .catch(() => undefined)
    .finally(() => carrying.delete(scope));
  carrying.set(scope, work);
}
