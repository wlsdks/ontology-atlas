import { getTauriInvoke, type TauriInvoke } from './tauri-vault-runtime';

/** One open question of a reserved document, shown with it rather than as a row of its own. */
export interface KeptQuestion {
  /** The question's first line in the document. */
  line: number;
  statement: string;
}

/** A concept document a person reserved: `review_state: human_decides`. */
export interface KeptRow {
  /** The concept document's folder-relative path without `.md`. */
  slug: string;
  /** The agent's `review_note`; `null` when none was left. */
  note: string | null;
  /** The document's open questions, in line order. */
  questions: KeptQuestion[];
}

/** An open question of a document nobody reserved. */
export interface QuestionRow {
  slug: string;
  line: number;
  statement: string;
}

/** The folder's rows for For you: reserved documents by slug, then questions by slug and line. */
export interface ForYouVaultRows {
  kept: KeptRow[];
  questions: QuestionRow[];
}

/**
 * What the folder's concept documents hold for a person to decide; `null` outside the installed app.
 * `invoke` is the app's own unless a test hands in another.
 */
export async function readForYouRows(rootPath: string, invoke: TauriInvoke | null = getTauriInvoke()): Promise<ForYouVaultRows | null> {
  if (!invoke) return null;
  return invoke<ForYouVaultRows>('for_you_rows', { rootPath });
}

/** How many rows `readForYouRows` lists, a reserved document counting once; `null` outside the installed app. */
export async function readForYouRowCount(rootPath: string, invoke: TauriInvoke | null = getTauriInvoke()): Promise<number | null> {
  if (!invoke) return null;
  return invoke<number>('for_you_row_count', { rootPath });
}
