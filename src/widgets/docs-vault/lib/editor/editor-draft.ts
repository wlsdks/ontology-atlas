import { draftStorageKey } from '@/entities/docs-vault';
import {
  parseStoredJson,
  readStoredText,
  removeStoredText,
  writeStoredJson,
} from '@/shared/lib/preferences/preference-storage/browser-storage';

export interface EditorDraft {
  slug: string;
  content: string;
  diskContent: string;
  diskMtime?: number;
  updatedAt: number;
  /** Texts of the person's own put aside while another shows, the next to come back first; absent when none is. */
  aside?: readonly string[];
}

/** A stored draft is trusted only when it names this slug and every field has its type. */
export function parseEditorDraft(raw: string, slug: string): EditorDraft | null {
  const parsed = parseStoredJson(raw) as Partial<EditorDraft> | null | undefined;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.slug !== slug ||
    typeof parsed.content !== 'string' ||
    typeof parsed.diskContent !== 'string' ||
    (parsed.diskMtime !== undefined && typeof parsed.diskMtime !== 'number') ||
    (parsed.aside !== undefined && !(Array.isArray(parsed.aside) && parsed.aside.every((text) => typeof text === 'string'))) ||
    typeof parsed.updatedAt !== 'number'
  ) {
    return null;
  }
  return parsed as EditorDraft;
}

const listeners = new Set<() => void>();

function draftsChanged() {
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` when a draft is written or cleared, in this window or in another one. */
export function subscribeEditorDrafts(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function readEditorDraft(vaultScope: string, slug: string): EditorDraft | null {
  if (typeof window === 'undefined') return null;
  const raw = readStoredText(draftStorageKey(vaultScope, slug));
  return raw ? parseEditorDraft(raw, slug) : null;
}

export function writeEditorDraft(vaultScope: string, draft: EditorDraft) {
  if (typeof window === 'undefined') return;
  writeStoredJson(draftStorageKey(vaultScope, draft.slug), draft);
  draftsChanged();
}

export function clearEditorDraft(vaultScope: string, slug: string) {
  if (typeof window === 'undefined') return;
  removeStoredText(draftStorageKey(vaultScope, slug));
  draftsChanged();
}

/**
 * Takes a document's draft along when the document moves. `movedText` puts into a text what the move
 * wrote into the file, so the moved draft is still an edit of the text on disk and saves as one. A
 * text it cannot change goes along as it was: the save may then ask, and nothing is lost.
 */
export async function moveEditorDraft(
  vaultScope: string,
  fromSlug: string,
  toSlug: string,
  movedText: (text: string) => Promise<string>,
): Promise<void> {
  const draft = readEditorDraft(vaultScope, fromSlug);
  if (!draft) return;
  const moved = (text: string) => movedText(text).catch(() => text);
  const [content, diskContent, ...aside] = await Promise.all([draft.content, draft.diskContent, ...(draft.aside ?? [])].map(moved)) as [string, string, ...string[]];
  writeEditorDraft(vaultScope, { ...draft, slug: toSlug, content, diskContent, ...(aside.length > 0 ? { aside } : {}) });
  // A full storage refuses the second copy without a word; the first is then the only one.
  if (readEditorDraft(vaultScope, toSlug)?.content !== content) return;
  clearEditorDraft(vaultScope, fromSlug);
}

export interface LoadedEditorContent {
  content: string;
  /** The text the next save is checked against: the disk text, or the one the draft was made from. */
  loadedText: string;
  /** The time of that version, which a new draft records. */
  loadedMtime: number | undefined;
  /** The file changed on disk after the draft was written. */
  diskChangedSinceDraft: boolean;
  /** The file changed, and the draft carries no mtime to compare a save against. */
  legacyDraftConflict: boolean;
  draftSavedAt: number | null;
  /** Texts of the person's own put aside, the next to come back first. */
  aside: readonly string[];
}

/**
 * What the editor opens with: the draft when it differs from the disk text, else the disk text.
 * A draft written against an older disk version keeps that version's mtime as the save baseline.
 */
export function resolveLoadedContent(
  draft: EditorDraft | null,
  diskText: string,
  docMtime: number | undefined,
): LoadedEditorContent {
  // With a text put aside the draft may be the file's own, untouched: then the file's newest text stands there.
  const isEdited = draft !== null && (draft.aside === undefined || draft.content !== draft.diskContent);
  const shouldRestoreDraft = isEdited && draft.content !== diskText;
  const diskChangedSinceDraft = shouldRestoreDraft && draft.diskContent !== diskText;
  return {
    content: shouldRestoreDraft ? draft.content : diskText,
    loadedText: diskChangedSinceDraft ? draft.diskContent : diskText,
    loadedMtime:
      diskChangedSinceDraft && typeof draft.diskMtime === 'number' ? draft.diskMtime : docMtime,
    diskChangedSinceDraft,
    legacyDraftConflict: diskChangedSinceDraft && typeof draft.diskMtime !== 'number',
    draftSavedAt: shouldRestoreDraft ? draft.updatedAt : null,
    aside: draft?.aside ?? [],
  };
}
