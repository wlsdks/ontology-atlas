import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

/**
 * The only caller of the `read_source_*` commands (`src-tauri/src/source_text.rs`). Each takes the
 * opened folder's path and the file's path inside it, as the folder walk lists it. A call rejects
 * with a code (`useSourceFailureReason` says it in words), or with `no-runtime` outside the app.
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

async function ask<T>(command: string, args: Record<string, string>): Promise<T> {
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
