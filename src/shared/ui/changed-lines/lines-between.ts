import { alignLinesQuadratic, type AlignedRow } from '@/shared/lib/align-lines';
import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';

import type { ChangedLine } from './changed-lines';

/** `null`: there was no text before, or none that is known. */
interface TwoTexts {
  before: string | null;
  after: string;
}

/** Unchanged lines kept on each side of a changed one, as Git keeps them. */
const LINES_AROUND = 3;
const GAP: ChangedLine = { kind: 'gap', old: null, new: null, pieces: [] };

const endsLine = (text: string) => text.endsWith('\n');
/** Whether every line of both ends the same way, so that the ends say nothing about the change. */
const endsAlike = (...texts: string[]) => new Set(texts.flatMap((text) => text.match(/\r?\n/g) ?? [])).size <= 1;

/** Exact ends keep a carriage return, which is then spelled out; a last break kept leaves an empty line after it. */
const linesOf = (text: string, { hasExactEnds, hasLastBreak }: { hasExactEnds: boolean; hasLastBreak: boolean }): string[] => {
  if (text === '') return [];
  const whole = hasLastBreak ? text : text.replace(/\r?\n$/, '');
  return whole.split(hasExactEnds ? '\n' : /\r?\n/);
};

/** What the change does to the last line break, which no line shows by itself. */
export function lastBreakOf({ before, after }: TwoTexts): 'goes' | 'comes' | null {
  if (!before || !after || endsLine(before) === endsLine(after)) return null;
  return endsLine(before) ? 'goes' : 'comes';
}

const lineOf = (kind: 'same' | 'removed' | 'added', text: string): ChangedLine =>
  // No numbers: an edit says which text it replaces, not where in the file that text stands.
  ({ kind, old: null, new: null, pieces: [{ text: spelledOut(text), marked: false }] });

/** The lines that tell one text from the other, a removed run before the added run that takes its place. */
export function linesBetween({ before, after }: TwoTexts): ChangedLine[] {
  const how = { hasExactEnds: !endsAlike(before ?? '', after), hasLastBreak: lastBreakOf({ before, after }) !== null };
  const now = linesOf(before ?? '', how);
  const next = linesOf(after, how);
  const rows = alignLinesQuadratic(now, next);
  if (!rows) return [...now.map((text) => lineOf('removed', text)), ...next.map((text) => lineOf('added', text))];
  const near = rowsNearAChange(rows);
  const lines: ChangedLine[] = [];
  let skipped = false;
  let index = 0;
  while (index < rows.length) {
    const row = rows[index]!;
    if (!near[index]) {
      skipped = lines.length > 0;
      index += 1;
      continue;
    }
    if (skipped) lines.push(GAP);
    skipped = false;
    if (row.kind === 'same') {
      lines.push(lineOf('same', row.left!.text));
      index += 1;
      continue;
    }
    const run: AlignedRow[] = [];
    while (index < rows.length && rows[index]!.kind !== 'same') run.push(rows[index++]!);
    lines.push(...run.flatMap(({ left }) => (left ? [lineOf('removed', left.text)] : [])));
    lines.push(...run.flatMap(({ right }) => (right ? [lineOf('added', right.text)] : [])));
  }
  return lines;
}

function rowsNearAChange(rows: readonly AlignedRow[]): boolean[] {
  const near = rows.map(() => false);
  rows.forEach((row, index) => {
    if (row.kind !== 'same') near.fill(true, Math.max(0, index - LINES_AROUND), index + LINES_AROUND + 1);
  });
  return near;
}
