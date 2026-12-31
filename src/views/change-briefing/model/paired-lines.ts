import { changedWords } from '@/shared/lib/changed-words';

/** One side of a row: a line of the file, or `null` where only the other side has one. */
export interface SideLine {
  number: number;
  /** The line in runs; `isChanged` marks what differs from the line across it. */
  runs: readonly { text: string; isChanged: boolean }[];
}

export type PairedRow =
  | { kind: 'same' | 'changed'; before: SideLine | null; now: SideLine | null }
  /** Lines that are the same on both sides, left out. */
  | { kind: 'fold'; rows: readonly PairedRow[] };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
/** Unchanged lines shown beside a change before the rest is folded. */
const CONTEXT_LINES = 3;
/** A fold that hides fewer lines than this saves nothing. */
const FOLD_MIN = 6;

/** The two sides of one hunk, row by row, long unchanged runs folded. O(length + words² of a changed line). */
export function pairedLines(patch: string): PairedRow[] {
  const rows: PairedRow[] = [];
  let [oldNumber, newNumber] = [1, 1];
  let removed: string[] = [];
  let written: string[] = [];
  const pair = () => {
    for (let at = 0; at < Math.max(removed.length, written.length); at += 1) {
      const [before, now] = [removed[at], written[at]];
      const runs = before !== undefined && now !== undefined ? changedSides(before, now) : { before: whole(before), now: whole(now) };
      rows.push({
        kind: 'changed',
        before: before === undefined ? null : { number: oldNumber + at, runs: runs.before },
        now: now === undefined ? null : { number: newNumber + at, runs: runs.now },
      });
    }
    oldNumber += removed.length;
    newNumber += written.length;
    [removed, written] = [[], []];
  };
  for (const line of patch.split('\n')) {
    const start = HUNK.exec(line);
    if (start) {
      [oldNumber, newNumber] = [Number(start[1]), Number(start[2])];
      continue;
    }
    const text = line.slice(1).replace(/\r$/, '');
    if (line.startsWith('-')) {
      if (written.length > 0) pair();
      removed.push(text);
    } else if (line.startsWith('+')) {
      written.push(text);
    } else if (line.startsWith(' ')) {
      pair();
      rows.push({ kind: 'same', before: { number: oldNumber, runs: whole(text) }, now: { number: newNumber, runs: whole(text) } });
      oldNumber += 1;
      newNumber += 1;
    }
  }
  pair();
  return folded(rows);
}

/** The lines a fold leaves out put back. */
export const unfolded = (rows: readonly PairedRow[]): PairedRow[] => rows.flatMap((row) => (row.kind === 'fold' ? row.rows : [row]));

const whole = (text = '') => [{ text, isChanged: false }];

/** The first line stays, since it names what the lines belong to. */
function folded(rows: readonly PairedRow[]): PairedRow[] {
  const isNearChange = rows.map(() => false);
  rows.forEach((row, at) => {
    if (row.kind !== 'changed') return;
    for (let near = Math.max(0, at - CONTEXT_LINES); near <= Math.min(rows.length - 1, at + CONTEXT_LINES); near += 1) isNearChange[near] = true;
  });
  const shown: PairedRow[] = [];
  let run: PairedRow[] = [];
  const close = () => {
    if (run.length >= FOLD_MIN) shown.push({ kind: 'fold', rows: run });
    else shown.push(...run);
    run = [];
  };
  rows.forEach((row, at) => {
    if (at === 0 || isNearChange[at]) {
      close();
      shown.push(row);
    } else run.push(row);
  });
  close();
  return shown;
}

type Runs = SideLine['runs'];

/** The words each line does not share with the other. */
function changedSides(before: string, now: string): { before: Runs; now: Runs } {
  const runs = changedWords(before, now);
  if (runs === null) return { before: whole(before), now: whole(now) };
  const side = (left: 'removed' | 'added'): Runs => runs.filter(({ is }) => is !== left).map(({ text, is }) => ({ text, isChanged: is !== 'same' }));
  return { before: side('added'), now: side('removed') };
}
