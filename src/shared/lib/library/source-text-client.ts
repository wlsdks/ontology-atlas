import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

/**
 * The only caller of the `read_source_*` commands (`src-tauri/src/source_text.rs`) and of the
 * source search (`src-tauri/src/source_search.rs`). Each takes the opened folder's path and the
 * path inside it of each file, as the folder walk lists it. A call rejects with a code (`useSourceFailureReason` says it in words), or with `no-runtime` outside the app.
 */

export interface SourceUnit {
  /** The address a citation writes after `#`. */
  anchor: string;
  text: string;
  kind: 'line' | 'row' | 'heading' | 'paragraph';
  /** The heading a DOCX paragraph sits under, headings included; `null` before the first one. */
  heading?: string | null;
  /** The worksheet an XLSX row came from, by its own name. */
  sheet?: string;
}

type SourceTextFormat = 'docx' | 'xlsx' | 'csv' | 'text' | 'html' | 'pdf' | 'binary';

/** Facts of the very bytes the text was read from. */
interface SourceRead {
  sha256: string;
  /** Whole milliseconds since 1970, as the folder listing gives a file's time. */
  mtimeMs: number;
  byteLength: number;
  format: SourceTextFormat;
  /** Reading stopped partway, so the reply is of the part before that and not of the whole file. */
  stopped: boolean;
  /** The reader's English note on the file, for an agent. */
  note?: string;
}

export interface SourceUnits extends SourceRead {
  units: SourceUnit[];
}

export interface SourcePassage extends SourceRead {
  /**
   * `resolved`: `cited` holds what the anchor names. `unresolved`: what was read has nothing at that
   * address; the rest may, when `stopped`. `no-text`: the file gave no text.
   */
  state: 'resolved' | 'unresolved' | 'no-text';
  /** More than one for a heading's anchor, which its paragraphs carry too: the section is cited. */
  cited: SourceUnit[];
  /** Up to two units either side of the cited ones. */
  before: SourceUnit[];
  after: SourceUnit[];
  unitCount: number;
  /** The numbered anchors of the headings that share the name an unresolved anchor spells. */
  candidates: string[];
}

export interface SourceOutline extends SourceRead {
  unitCount: number;
  /** A DOCX heading's own address, a Markdown heading's line. */
  headings: Array<{ anchor: string; title: string }>;
  /** Worksheets that hold text and how many rows each holds, in the workbook's order. */
  sheets: Array<{ sheet: string; rows: number }>;
  /** No text was read, so the counts say nothing about the file. */
  unreadable: boolean;
}

async function ask<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<T>(command, args);
}

/** Every citable unit of the file. */
export function readSourceUnits(rootPath: string, relativePath: string): Promise<SourceUnits> {
  return ask('read_source_units', { rootPath, relativePath });
}

/** The passage `anchor` names. */
export function readSourcePassage(rootPath: string, relativePath: string, anchor: string): Promise<SourcePassage> {
  return ask('read_source_passage', { rootPath, relativePath, anchor });
}

/** The file's headings and sheets, without its contents. */
export function readSourceOutline(rootPath: string, relativePath: string): Promise<SourceOutline> {
  return ask('read_source_outline', { rootPath, relativePath });
}

/** One searched file that holds the needle. */
export interface FoundSource {
  /** The file's place in the paths asked about. */
  file: number;
  /** How many of its units hold the needle. */
  matches: number;
  /** The first of them, verbatim; of a text or heading over 2 KB, the part around the needle or its beginning. */
  unit: SourceUnit;
}

/** Files answered while others are still being read; the reply tells which of those without a hit could not be read. */
export interface SourceSearchProgress {
  read: number[];
  hits: FoundSource[];
}

/** The whole answer, whatever progress said before it. */
export interface SourceSearchReply {
  hits: FoundSource[];
  /** Files were left out: the last ones, when they had grown past what one search reads, or one with more text than it takes from a file. */
  capped: boolean;
  /** Their places among the paths asked about: those that could not be read or are of a kind the app takes no text from, as a PDF, so nothing is known of their text. */
  unread: number[];
}

/**
 * Higher for each request of this page and of every page this window loaded before it, so a request
 * an older page sent last never outranks the first of this one.
 */
let lastNumber = Date.now();
const nextNumber = () => {
  lastNumber += 1;
  return lastNumber;
};

/**
 * Searches the files for a needle already in lower case. The app keeps their text until
 * `closeSourceSearch`, so a later needle reads only a file that changed; it ends the search before
 * it, which rejects with `cancelled`.
 */
export function searchSourceUnits(
  { rootPath, needle, paths }: { rootPath: string; needle: string; paths: readonly string[] },
  onProgress: (landed: SourceSearchProgress) => void,
): Promise<SourceSearchReply> {
  // Outside the app there is no bridge to make a channel with; `ask` says so.
  const progress = isTauri() ? new Channel<SourceSearchProgress>(onProgress) : null;
  return ask('search_source_units', { rootPath, number: nextNumber(), needle, paths, progress });
}

/** Drops the text the app kept for this window's search. A search asked for later is not touched. */
export function closeSourceSearch(): Promise<void> {
  return ask('close_source_search', { number: nextNumber() });
}
