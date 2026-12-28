import type { LibraryWriteUp, SourceCompileState } from '@/shared/lib/open-vault/library-protocol';

import type { VaultSourceFile } from './vault-manifest';

/** A page written from a source, as Rust lists it. */
export type LibraryWriteUpLink = LibraryWriteUp;

/**
 * A file under `sources/` with what Rust says became of it (`open_vault_library`). Nothing here is
 * worked out on the page: before the first answer every source is `checking`.
 */
export interface LibrarySourceRow extends VaultSourceFile {
  state: SourceCompileState;
  /** The slugs of the pages that cite it. */
  citedBy: readonly string[];
  /** The slug of the page about it; one that only cites it is not here. */
  page?: string;
  /** The Sources table's row it counts in by folder: `root` or `folder:<name>`. */
  folder?: string;
  /** No bytes and no page: there is nothing to write one from. */
  isBlank?: boolean;
  /** The write button acts on it: it has no page, or one that is not of the file as it is. */
  needsCompile?: boolean;
  /** Of a `compiled` source, the local day of its earliest page, in days since 1970-01-01. */
  compiledDay?: number;
  /** Pages to write again because the file is not the one they recorded; saved answers are reviewed elsewhere. */
  reviewPages?: readonly string[];
  /** Its pages, by slug. */
  writeUps?: readonly LibraryWriteUpLink[];
}

/** Whether a source waits for its first page. An empty file has none either, and nothing to write one from. */
export function awaitsFirstPage(source: Pick<LibrarySourceRow, 'state' | 'isBlank'>): boolean {
  return source.state === 'not-compiled' && !source.isBlank;
}

/** A page under `wiki/`, as the Library lists it. */
export interface LibraryWikiPage {
  slug: string;
  title: string;
  sourcePaths: readonly string[];
  createdBy: string | null;
  compiledAt: string | null;
  summary?: string;
  tags?: readonly string[];
}

/** A source a page cites; `state` is `null` when the folder holds no such file. */
export interface LibraryOriginalLink {
  path: string;
  name: string;
  state: SourceCompileState | null;
}
