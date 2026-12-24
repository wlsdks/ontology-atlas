import {
  parseStoredJson,
  readStoredText,
  removeStoredText,
  writeStoredJson,
} from '@/shared/lib/preferences/preference-storage/browser-storage';

import { draftStorageKey, inLineFeeds } from './editor-text';

export interface EditorDraft {
  slug: string;
  /** The document's own title: once its file is gone, nothing else can name these words. */
  title?: string;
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
    (parsed.title !== undefined && typeof parsed.title !== 'string') ||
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
 * What stays of a draft once `sent` is in its file, which then reads `written`: nothing when the draft
 * is the text just saved; words typed since, or put aside, stay as an edit of the file as it is now.
 */
export function draftAfterSave(draft: EditorDraft, sent: string, written: string): EditorDraft | null {
  const aside = (draft.aside ?? []).filter((text) => text !== sent);
  const isSaved = draft.content === sent;
  if (isSaved && aside.length === 0) return null;
  const { aside: _asideBefore, ...kept } = draft;
  return { ...kept, content: isSaved ? written : draft.content, diskContent: written, ...(aside.length > 0 ? { aside } : {}) };
}

/** Settles the stored draft of a document whose save has just finished (`draftAfterSave`). */
export function settleSavedDraft(vaultScope: string, slug: string, sent: string, written: string): void {
  const draft = readEditorDraft(vaultScope, slug);
  const left = draft && draftAfterSave(draft, sent, written);
  if (left) writeEditorDraft(vaultScope, left);
  else clearEditorDraft(vaultScope, slug);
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

/**
 * Puts a document's draft under the name another program gave its file, whose text that left as it was.
 * Unsaved words already waiting under that name are put aside beside it, never dropped. False when the
 * storage refuses it; both names then keep what they had.
 */
export function carryEditorDraft(vaultScope: string, draft: EditorDraft, toSlug: string): boolean {
  const stored = readEditorDraft(vaultScope, draft.slug);
  const there = readEditorDraft(vaultScope, toSlug);
  const waiting = there ? [...(there.content === there.diskContent ? [] : [there.content]), ...(there.aside ?? [])] : [];
  const aside = [...new Set([...(draft.aside ?? []), ...waiting])].filter((text) => text !== draft.content);
  const { aside: _asideBefore, ...own } = draft;
  // One copy fits where two may not.
  clearEditorDraft(vaultScope, draft.slug);
  writeEditorDraft(vaultScope, { ...own, slug: toSlug, ...(aside.length > 0 ? { aside } : {}) });
  const kept = readEditorDraft(vaultScope, toSlug);
  if (kept?.content === draft.content && kept.updatedAt === draft.updatedAt) return true;
  if (stored) writeEditorDraft(vaultScope, stored);
  return false;
}

export interface LoadedEditorContent {
  /** In line feeds, as the text field holds it. */
  content: string;
  /** The exact text the next save is checked against: the disk text, or the one the draft was made from. */
  loadedText: string;
  /** The time of that version, which a new draft records. */
  loadedMtime: number | undefined;
  /** The file changed on disk after the draft was written. */
  diskChangedSinceDraft: boolean;
  /** The file changed, and the draft carries no mtime to compare a save against. */
  legacyDraftConflict: boolean;
  /** Texts of the person's own put aside, the next to come back first. */
  aside: readonly string[];
}

/**
 * What the editor opens with: the draft when it differs from the disk text, else the disk text.
 * A draft written against an older disk version keeps that version's mtime as the save baseline.
 * Texts are compared by their words: line endings alone are no edit and no change of the file.
 */
export function resolveLoadedContent(
  draft: EditorDraft | null,
  diskText: string,
  docMtime: number | undefined,
): LoadedEditorContent {
  const disk = inLineFeeds(diskText);
  const drafted = draft && inLineFeeds(draft.content);
  const madeFrom = draft && inLineFeeds(draft.diskContent);
  // With a text put aside the draft may be the file's own, untouched: then the file's newest text stands there.
  const isEdited = draft !== null && (draft.aside === undefined || drafted !== madeFrom);
  const restored = isEdited && drafted !== disk ? drafted : null;
  const diskChangedSinceDraft = restored !== null && madeFrom !== disk;
  const hasTime = typeof draft?.diskMtime === 'number';
  return {
    content: restored ?? disk,
    loadedText: diskChangedSinceDraft && draft ? draft.diskContent : diskText,
    loadedMtime: diskChangedSinceDraft && hasTime ? draft?.diskMtime : docMtime,
    diskChangedSinceDraft,
    legacyDraftConflict: diskChangedSinceDraft && !hasTime,
    aside: (draft?.aside ?? []).map(inLineFeeds),
  };
}
