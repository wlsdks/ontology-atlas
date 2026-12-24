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
/** Two lines that share less than this say nothing by their common words. */
const SHARED_WORDS_MIN = 0.4;
/** The comparison of two lines is O(words × words). */
const WORDS_MAX = 300;

/** The two sides of one hunk, row by row, long unchanged runs folded. O(length + words² of a changed line). */
export function pairedLines(patch: string): PairedRow[] {
  const rows: PairedRow[] = [];
  let [oldNumber, newNumber] = [1, 1];
  let removed: string[] = [];
  let written: string[] = [];
  const pair = () => {
    for (let at = 0; at < Math.max(removed.length, written.length); at += 1) {
      const [before, now] = [removed[at], written[at]];
      const runs = before !== undefined && now !== undefined ? changedWords(before, now) : { before: whole(before), now: whole(now) };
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

const wordsOf = (text: string) => text.match(/\w+|\s+|[^\w\s]/g) ?? [];

/** The words each line does not share with the other, by their longest common order. */
function changedWords(before: string, now: string): { before: SideLine['runs']; now: SideLine['runs'] } {
  const [old, next] = [wordsOf(before), wordsOf(now)];
  const plain = { before: whole(before), now: whole(now) };
  if (old.length === 0 || next.length === 0 || old.length > WORDS_MAX || next.length > WORDS_MAX) return plain;
  const common = Array.from({ length: old.length + 1 }, () => new Uint16Array(next.length + 1));
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = next.length - 1; j >= 0; j -= 1) {
      common[i]![j] = old[i] === next[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  if (common[0]![0]! / Math.max(old.length, next.length) < SHARED_WORDS_MIN) return plain;
  const [oldRuns, newRuns]: [Run[], Run[]] = [[], []];
  let [i, j] = [0, 0];
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && old[i] === next[j]) {
      append(oldRuns, old[i]!, false);
      append(newRuns, next[j]!, false);
      i += 1;
      j += 1;
    } else if (j >= next.length || (i < old.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
      append(oldRuns, old[i]!, true);
      i += 1;
    } else {
      append(newRuns, next[j]!, true);
      j += 1;
    }
  }
  return { before: oldRuns, now: newRuns };
}

interface Run { text: string; isChanged: boolean }

function append(runs: Run[], text: string, isChanged: boolean): void {
  const last = runs.at(-1);
  if (last?.isChanged === isChanged) last.text += text;
  else runs.push({ text, isChanged });
}
