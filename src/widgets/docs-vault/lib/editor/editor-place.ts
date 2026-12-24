import { carryEditorDraft, draftStorageKey, readEditorDraft } from '@/entities/docs-vault';


/** Where the editor of a document stood when it was left. */
export interface EditorPlace {
  selectionStart: number;
  selectionEnd: number;
  scrollTop: number;
}

/* Held while the app runs, like the place of a page's scroll: after a restart a document opens to read. */
const places = new Map<string, EditorPlace>();
const editing = new Set<string>();
/** By document, what writes the words its open editor has not put in a draft yet. */
const flushes = new Map<string, () => void>();

export function registerEditorFlush(vaultScope: string, slug: string, flush: () => void): () => void {
  const key = draftStorageKey(vaultScope, slug);
  flushes.set(key, flush);
  return () => {
    if (flushes.get(key) === flush) flushes.delete(key);
  };
}

/** Another program renamed the document's file: its words, its caret and its open editor go to the new name. */
export function carryEditor(vaultScope: string, fromSlug: string, toSlug: string): void {
  const [from, to] = [draftStorageKey(vaultScope, fromSlug), draftStorageKey(vaultScope, toSlug)];
  flushes.get(from)?.();
  carryEditorDraft(vaultScope, fromSlug, toSlug);
  if (editing.delete(from)) editing.add(to);
  const place = places.get(from);
  if (place) places.set(to, place);
  places.delete(from);
}

export function keepEditorPlace(vaultScope: string, slug: string, place: EditorPlace): void {
  places.set(draftStorageKey(vaultScope, slug), place);
}

export function keptEditorPlace(vaultScope: string, slug: string): EditorPlace | null {
  return places.get(draftStorageKey(vaultScope, slug)) ?? null;
}

/** The document another screen sent the person to write: it opens in its editor once. */
let toWrite: string | null = null;

export function askToWrite(slug: string): void {
  toWrite = slug;
}

export function isAskedToWrite(slug: string): boolean {
  return toWrite === slug;
}

/** The document opened in its editor, or another one did: the ask is spent. */
export function endAskToWrite(): void {
  toWrite = null;
}

/** Records the mode a person chose for a document, so leaving it is not read as closing its editor. */
export function keepEditorMode(vaultScope: string, slug: string, isEditing: boolean): void {
  if (isEditing) editing.add(draftStorageKey(vaultScope, slug));
  else editing.delete(draftStorageKey(vaultScope, slug));
}

/** Whether the document was left in its editor with words its file does not hold. */
export function wasLeftWriting(vaultScope: string, slug: string): boolean {
  return editing.has(draftStorageKey(vaultScope, slug)) && readEditorDraft(vaultScope, slug) !== null;
}
