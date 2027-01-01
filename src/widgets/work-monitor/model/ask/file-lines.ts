import type { Line, Row } from '@/shared/contract/work-changes';

const CONTEXT = 3;
const LEAST_FOLD = 4;

/** Unchanged lines between two numbers of the new file. */
export interface LineRange {
  from: number;
  to: number;
}

export type Block = { is: 'line'; line: Line } | ({ is: 'fold'; lines: readonly Line[] } & LineRange) | { is: 'gap'; count: number }
  /** Lines that go, of which the first stand above it and, opened, the others below; its numbers are of the old file. */
  | ({ is: 'gone'; count: number; isOpen: boolean } & LineRange);

const isLine = (row: Row): row is Extract<Row, { kind: 'line' }> => row.kind === 'line';

/** Three lines each side of a change, and a fold for each longer stretch that was not opened. */
export function blocksOf(rows: readonly Row[], opened: readonly LineRange[]): Block[] {
  const blocks: Block[] = [];
  let same: Line[] = [];
  const line = (each: Line): Block => ({ is: 'line', line: each });
  const flush = (isAtEnd: boolean) => {
    const from = blocks.length === 0 ? 0 : CONTEXT;
    const to = isAtEnd ? same.length : same.length - CONTEXT;
    const inner = same.slice(from, Math.max(from, to));
    const range = { from: inner[0]?.after ?? 0, to: inner.at(-1)?.after ?? 0 };
    const isOpened = opened.some((each) => each.from <= range.to && each.to >= range.from);
    if (inner.length < LEAST_FOLD || isOpened) blocks.push(...same.map(line));
    else blocks.push(...same.slice(0, from).map(line), { is: 'fold', lines: inner, ...range }, ...same.slice(from + inner.length).map(line));
    same = [];
  };
  // Rust leaves out only what stands more than three lines from a change, so its gaps need no second fold beside them.
  const hasGaps = !rows.every(isLine);
  for (const row of rows) {
    if (row.kind === 'line' && row.line.change === 'same' && !hasGaps) {
      same.push(row.line);
      continue;
    }
    if (same.length > 0) flush(false);
    blocks.push(row.kind === 'gap' ? { is: 'gap', count: row.rows } : line(row.line));
  }
  if (same.length > 0) flush(true);
  return blocks;
}

const GONE_SHOWN = 3;
const MOST_GONE = 8;

/** Folds each longer run of removed lines that was not opened, or what takes their place would stand far below. */
export function withGoneFolded(blocks: readonly Block[], opened: readonly LineRange[]): Block[] {
  const out: Block[] = [];
  let at = 0;
  while (at < blocks.length) {
    const from = at;
    const run: Line[] = [];
    for (let block = blocks[at]; block?.is === 'line' && block.line.change === 'removed'; block = blocks[at]) {
      run.push(block.line);
      at += 1;
    }
    if (run.length === 0) {
      out.push(blocks[at]!);
      at += 1;
      continue;
    }
    const [first, last] = [run[GONE_SHOWN]?.before ?? 0, run.at(-1)!.before!];
    if (run.length <= MOST_GONE) {
      out.push(...blocks.slice(from, at));
      continue;
    }
    const isOpen = opened.some((each) => each.from === first);
    out.push(...blocks.slice(from, from + GONE_SHOWN), { is: 'gone', count: run.length - GONE_SHOWN, isOpen, from: first, to: last });
    if (isOpen) out.push(...blocks.slice(from + GONE_SHOWN, at));
  }
  return out;
}

export const linesIn = (rows: readonly Row[]): Line[] => rows.filter(isLine).map(({ line }) => line);

/** The added and removed lines that are shown, so the head counts what stands under it. */
export function sumOfRows(rows: readonly Row[]): { added: number; removed: number } {
  const lines = linesIn(rows);
  const count = (change: Line['change']) => lines.filter((line) => line.change === change).length;
  return { added: count('added'), removed: count('removed') };
}

export type NumberedLine = Pick<Line, 'before' | 'after'>;

export const numberOf = ({ before, after }: NumberedLine): number => after ?? before ?? 0;

/** The line that was on top; `text` is known only while the text it was read from is still in memory. */
export interface TopLine extends NumberedLine {
  text: string | null;
}

/** The line to put on top again: the same text nearest its old number, else the same number. */
export function lineOnTop(lines: readonly Line[], top: TopLine): Line | null {
  const side = lines.filter((line) => (line.after === null) === (top.after === null));
  const far = (line: Line) => Math.abs(numberOf(line) - numberOf(top));
  const nearest = (among: readonly Line[]) => among.reduce<Line | null>((best, line) => (best && far(best) <= far(line) ? best : line), null);
  return (top.text === null ? null : nearest(side.filter(({ text }) => text === top.text))) ?? nearest(side) ?? nearest(lines);
}

const TAB_LETTERS = 2;
const MOST_INDENT = 24;

/** Where the rest of a wrapped line starts, in letters: past the line's own indent, so it reads as no new line. */
export function wrapIndentOf(text: string): number {
  const indent = /^[ \t]*/.exec(text)![0];
  const letters = [...indent].reduce((sum, each) => sum + (each === '\t' ? TAB_LETTERS : 1), 0);
  return Math.min(letters, MOST_INDENT) + 2;
}

/** How many of `length` rows, whose bottoms only grow, reach below `edge`. */
export function countBelow(length: number, bottomOf: (at: number) => number, edge: number): number {
  let [from, to] = [0, length];
  while (from < to) {
    const middle = (from + to) >> 1;
    if (bottomOf(middle) > edge) to = middle;
    else from = middle + 1;
  }
  return length - from;
}
