import type { Line, Row } from '@/shared/contract/work-changes';

/** Unchanged lines shown on each side of a change, so that a person sees where it stands. */
const CONTEXT = 2;

/** One stretch that one side changed, in the line numbers of the text both began from; `to` is past its last line. */
interface Hunk {
  from: number;
  to: number;
  lines: Line[];
}

export interface Place {
  /** `both`: Git would stop at it in a merge. `alike`: both made the same of it. */
  is: 'both' | 'alike' | 'here' | 'there';
  here: Line[];
  there: Line[];
}

/** The first line of the file is 1; a line put in before old line n stands at n and takes none of it away. O(rows). */
function hunksOf(rows: readonly Row[]): Hunk[] {
  const hunks: Hunk[] = [];
  let open: Hunk | null = null;
  let next = 1;
  for (const row of rows) {
    if (row.kind === 'gap') {
      next += row.rows;
      open = null;
      continue;
    }
    const { line } = row;
    if (line.before !== null) next = line.before + 1;
    if (line.change === 'same') {
      open = null;
      continue;
    }
    if (!open) hunks.push((open = { from: line.change === 'removed' ? next - 1 : next, to: next, lines: [] }));
    open.to = next;
    open.lines.push(line);
  }
  return hunks;
}

/** What one side shows of the stretch: its own changes there, with the unchanged lines in and around it. */
function sideOf(rows: readonly Row[], { from, to }: Pick<Hunk, 'from' | 'to'>, hunks: readonly Hunk[]): Line[] {
  const own = new Set(hunks.flatMap(({ lines }) => lines));
  return rows.flatMap((row) => {
    if (row.kind === 'gap') return [];
    const { line } = row;
    const isNear = line.change === 'same' && line.before! >= from - CONTEXT && line.before! < to + CONTEXT;
    return own.has(line) || isNear ? [line] : [];
  });
}

const madeOf = (lines: readonly Line[], { from, to }: Pick<Hunk, 'from' | 'to'>) =>
  lines.flatMap(({ change, before, text }) => (change === 'added' || (change === 'same' && before! >= from && before! < to) ? [text] : [])).join('\n');

const takesAway = (lines: readonly Line[]) => lines.filter(({ change }) => change === 'removed').length;

/**
 * Every place either side changed, from the top of the file. Two changes that overlap or touch are one place, as
 * they are to Git. O((hunks here + hunks there) x rows).
 */
export function placesOf(here: readonly Row[], there: readonly Row[]): Place[] {
  const all = [...hunksOf(here).map((hunk) => ({ hunk, isHere: true })), ...hunksOf(there).map((hunk) => ({ hunk, isHere: false }))].sort((a, b) => a.hunk.from - b.hunk.from || a.hunk.to - b.hunk.to);
  const stretches: { from: number; to: number; here: Hunk[]; there: Hunk[] }[] = [];
  for (const { hunk, isHere } of all) {
    let last = stretches.at(-1);
    if (!last || hunk.from > last.to) stretches.push((last = { from: hunk.from, to: hunk.to, here: [], there: [] }));
    last.to = Math.max(last.to, hunk.to);
    (isHere ? last.here : last.there).push(hunk);
  }
  return stretches.map((stretch) => {
    if (stretch.there.length === 0) return { is: 'here', here: sideOf(here, stretch, stretch.here), there: [] };
    if (stretch.here.length === 0) return { is: 'there', here: [], there: sideOf(there, stretch, stretch.there) };
    const sides = { here: sideOf(here, stretch, stretch.here), there: sideOf(there, stretch, stretch.there) };
    const isAlike = madeOf(sides.here, stretch) === madeOf(sides.there, stretch) && takesAway(sides.here) === takesAway(sides.there);
    return { is: isAlike ? 'alike' : 'both', ...sides };
  });
}

/** What one side changed, where the two cannot be laid beside each other. */
export const changesAloneOf = (rows: readonly Row[]): Line[][] => hunksOf(rows).map((hunk) => sideOf(rows, hunk, [hunk]));
