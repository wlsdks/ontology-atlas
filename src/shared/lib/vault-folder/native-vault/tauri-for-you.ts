import { getTauriInvoke, type TauriInvoke } from './tauri-vault-runtime';

/** One open question of a reserved document, shown with it rather than as a row of its own. */
export interface KeptQuestion {
  /** The question's first line in the document. */
  line: number;
  statement: string;
}

/**
 * What the map calls a row's concept, in the language the rows were read in: `display_<locale>`,
 * else `display`, else the title before its first ` (`; `null` where the document says none.
 */
export interface ConceptLabel {
  name: string | null;
  /** The name of the domain the document's `domain` names. */
  domain: string | null;
}

/** A concept document a person reserved: `review_state: human_decides`. */
export interface KeptRow extends ConceptLabel {
  /** The concept document's folder-relative path without `.md`. */
  slug: string;
  /** The agent's `review_note`; `null` when none was left. */
  note: string | null;
  /** The document's open questions, in line order. */
  questions: KeptQuestion[];
}

/** An open question of a document nobody reserved. */
export interface QuestionRow extends ConceptLabel {
  slug: string;
  line: number;
  statement: string;
}

/** An uncertainty line of a document that a read or a run settles, not a person. */
export interface UnverifiedLine {
  /** Its first line in the document. */
  line: number;
  statement: string;
}

/** What a document with a kept or question row already says, so the person can answer from it. */
export interface RowDocument {
  slug: string;
  /** Its first paragraph, whole; `null` when it has none. */
  definition: string | null;
  /** The items under `## Excludes`, in order; empty when the section is missing. */
  excludes: string[];
  /** The items under `## Includes`, in order; empty when the section is missing. */
  includes: string[];
  /** Its other open uncertainty lines, in line order; never one listed as a question. */
  unverified: UnverifiedLine[];
  /** The frontmatter's `path`, as written. */
  path: string | null;
  /** The characters of the definition, both lists and the unverified lines. */
  readingChars: number;
}

/** The folder's rows for For you: reserved documents by slug, then questions by slug and line. */
export interface ForYouVaultRows {
  kept: KeptRow[];
  questions: QuestionRow[];
  /** One entry for each document with a row or named as answered, by slug; none for one that could not be read again. */
  documents: RowDocument[];
}

/**
 * What the folder's concept documents hold for a person to decide, each concept named in `locale`;
 * `null` outside the installed app. `answered` names documents whose question a person just
 * answered: each comes back in `documents` as it now reads, though it has no row any more; the rows
 * do not change, and Rust reads the first 64 names and leaves out one the folder does not list.
 * `invoke` is the app's own unless a test hands in another.
 */
export async function readForYouRows(
  rootPath: string,
  locale: string,
  answered: readonly string[] = [],
  invoke: TauriInvoke | null = getTauriInvoke(),
): Promise<ForYouVaultRows | null> {
  if (!invoke) return null;
  return invoke<ForYouVaultRows>('for_you_rows', { rootPath, locale, answered: [...answered] });
}

/** How many rows `readForYouRows` lists, a reserved document counting once; `null` outside the installed app. */
export async function readForYouRowCount(rootPath: string, invoke: TauriInvoke | null = getTauriInvoke()): Promise<number | null> {
  if (!invoke) return null;
  return invoke<number>('for_you_row_count', { rootPath });
}
