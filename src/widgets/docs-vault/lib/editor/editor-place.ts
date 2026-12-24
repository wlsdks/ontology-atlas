import { carryEditorDraft, clearEditorDraft, draftStorageKey, readEditorDraft, writeEditorDraft, type EditorDraft } from '@/entities/docs-vault';


/** Where the editor of a document stood when it was left. */
export interface EditorPlace {
  selectionStart: number;
  selectionEnd: number;
  scrollTop: number;
}

/* Held while the app runs, like the place of a page's scroll: after a restart a document opens to read. */
const places = new Map<string, EditorPlace>();
const editing = new Set<string>();
/** By document, the words its open editor holds, whether or not the storage took them. */
const openDrafts = new Map<string, () => EditorDraft | null>();

export function registerOpenDraft(vaultScope: string, slug: string, held: () => EditorDraft | null): () => void {
  const key = draftStorageKey(vaultScope, slug);
  openDrafts.set(key, held);
  return () => {
    if (openDrafts.get(key) === held) openDrafts.delete(key);
  };
}

/** Words taken along from one name of a document to another, and the draft that waited there before. */
export interface CarriedWords {
  from: string;
  to: string;
  draft: EditorDraft | null;
  replaced: EditorDraft | null;
}

/**
 * Another program renamed the document's file: its words, its caret and its open editor go to the new
 * name. Null when the storage has no room for the words there, and nothing has moved.
 */
export function carryEditor(vaultScope: string, from: string, to: string): CarriedWords | null {
  const [fromKey, toKey] = [draftStorageKey(vaultScope, from), draftStorageKey(vaultScope, to)];
  const draft = openDrafts.get(fromKey)?.() ?? readEditorDraft(vaultScope, from);
  const replaced = draft && readEditorDraft(vaultScope, to);
  if (draft && !carryEditorDraft(vaultScope, draft, to)) return null;
  if (editing.has(fromKey)) editing.add(toKey);
  const place = places.get(fromKey);
  if (place) places.set(toKey, place);
  return { from, to, draft, replaced };
}

/** Undoes `carryEditor`; words typed under the old name since stay as they are. */
export function takeBackEditor(vaultScope: string, { from, to, draft, replaced }: CarriedWords): void {
  if (!draft) return;
  clearEditorDraft(vaultScope, to);
  if (replaced) writeEditorDraft(vaultScope, replaced);
  if (!readEditorDraft(vaultScope, from)) writeEditorDraft(vaultScope, draft);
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
