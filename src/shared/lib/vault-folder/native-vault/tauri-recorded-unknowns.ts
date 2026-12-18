import { getTauriInvoke } from './tauri-vault-runtime';

/** `unread`: a plain list item; `needsRun`: an open task item; `question`: ends with `?`; `raised`: a reserved document. */
export type UnknownState = 'unread' | 'needsRun' | 'question' | 'raised';

export interface RecordedUnknown {
  /** The concept document's folder-relative path without `.md`. */
  slug: string;
  /** The item's first line in the document; `null` for a raised document, which has no line. */
  line: number | null;
  /** The item's text, continuation lines folded; a raised row's review note, or empty. */
  statement: string;
  state: UnknownState;
  /** Folder or code paths the statement names, as written. */
  paths: string[];
}

export interface RecordedUnknowns {
  /** Ordered by slug, then line, a raised row first. */
  rows: RecordedUnknown[];
  documentsRead: number;
  documentsUnreadable: number;
}

/** The figures of `RecordedUnknowns` without the rows; `forYou` counts questions and reserved documents. */
export interface RecordedUnknownCounts {
  unread: number;
  needsRun: number;
  forYou: number;
  documentsRead: number;
  documentsUnreadable: number;
}

/** What the folder's concept documents record as unknown; `null` outside the installed app. */
export async function nativeRecordedUnknowns(rootPath: string): Promise<RecordedUnknowns | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<RecordedUnknowns>('recorded_unknowns', { rootPath });
}

/** `nativeRecordedUnknowns` of `notes` the page holds as text, each beside its slug. */
export async function recordedUnknownsInTexts(notes: ReadonlyArray<readonly [string, string]>): Promise<RecordedUnknowns | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<RecordedUnknowns>('recorded_unknowns_in_texts', { notes });
}

/** How many of each figure the folder records, from the same walk without the rows' text. */
export async function nativeRecordedUnknownCounts(rootPath: string): Promise<RecordedUnknownCounts | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<RecordedUnknownCounts>('recorded_unknown_counts', { rootPath });
}
