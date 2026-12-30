import type { CommonHolder } from './ports';

/** How the list of ports takes its height: which boxes stand in one column, and how many ports an app names. */

interface Heights { least: number; most: number }
type Kind = 'server' | 'next' | 'common' | 'app';
export const HEIGHTS: Record<'full' | 'folded', Record<Kind, Heights>> = {
  full: { server: { least: 40, most: 56 }, next: { least: 40, most: 50 }, common: { least: 32, most: 44 }, app: { least: 32, most: 44 } },
  folded: { server: { least: 48, most: 56 }, next: { least: 48, most: 56 }, common: { least: 32, most: 44 }, app: { least: 48, most: 56 } },
};
const FIELD = 40;
const STRIP = 32;
const BOX_PADDING = 8;
/** What one more line of ports adds to the row of an app. */
const LINE = 22;
const IN_A_LINE = 3;

/** Ports of an app that stand in `lines` lines; a last one takes the place that would only count it. */
export const shownCount = (ports: number, lines: number): number => (ports <= lines * IN_A_LINE + 1 ? ports : lines * IN_A_LINE);

/** `ports` as the lines they stand in, the last of which may have one more. */
export function inLines(ports: readonly number[], lines: number): number[][] {
  return Array.from({ length: lines }, (_, index) => ports.slice(index * IN_A_LINE, index === lines - 1 ? undefined : (index + 1) * IN_A_LINE));
}

/** What the row of an app takes of the height, in rows of one line. */
export const appWeight = (lines: number, isFolded: boolean): number => 1 + ((lines - 1) * LINE) / HEIGHTS[isFolded ? 'folded' : 'full'].app.most;

export interface Rows {
  servers: number;
  worktrees: number;
  /** A row under the worktrees opens the rest of them. */
  hasFold: boolean;
  common: number;
  /** How many ports each app has, in the order of the rows. */
  apps: readonly number[];
}

/** One column of worktrees where that still fits, and further lines of ports only once every row is at its most. O(rows). */
export function roomOf(height: number, isFolded: boolean, { servers, worktrees, hasFold, common, apps }: Rows): { columns: 1 | 2; appLines: number[] } {
  const heights = HEIGHTS[isFolded ? 'folded' : 'full'];
  const tall = (end: keyof Heights, columns: 1 | 2) => {
    const rows: [Kind, number][] = [['server', servers], ['next', Math.ceil(worktrees / columns) + (hasFold ? 1 : 0)], ['common', common], ['app', apps.length]];
    return rows.reduce((sum, [kind, count]) => sum + (count === 0 ? 0 : STRIP + BOX_PADDING + count * heights[kind][end]), FIELD);
  };
  const columns = tall('least', 1) <= height ? 1 : 2;
  let left = height - tall('most', columns);
  const appLines = apps.map((ports) => {
    const more = Math.max(0, Math.min(Math.ceil((ports - 1) / IN_A_LINE) - 1, Math.floor(left / LINE)));
    left -= more * LINE;
    return 1 + more;
  });
  return { columns, appLines };
}

const WORKTREES_SHOWN = 12;

/** Those where something goes on, then the others, each as they came; `rest` stands behind a fold. */
export function foldedOf<T>(worktrees: readonly T[], isBusy: (worktree: T) => boolean): { first: T[]; rest: T[] } {
  const ordered = [...worktrees.filter(isBusy), ...worktrees.filter((each) => !isBusy(each))];
  return { first: ordered.slice(0, WORKTREES_SHOWN), rest: ordered.slice(WORKTREES_SHOWN) };
}

export interface CommonCell {
  key: string;
  holder: CommonHolder['holder'] | null;
  ports: readonly number[];
}

const NUMBER = 56;
/** Where the numbers begin, in a line with the ports of the apps under them; nearer where that leaves too little. */
const FROM = { wide: 198, near: 120 } as const;
const END = 8;

/** The free ones, then who has the others, two in a row where both fit. */
export function commonRowsOf({ free, untried, held }: { free: readonly number[]; untried: readonly number[]; held: readonly CommonHolder[] }, width: number, isFolded: boolean): { from: number; rows: CommonCell[][] } {
  const half = isFolded ? width : width / 2;
  const from = FROM.wide + free.length * NUMBER + END <= half ? FROM.wide : FROM.near;
  const cells: CommonCell[] = [{ key: 'untried', holder: null, ports: untried }, { key: 'free', holder: null, ports: free }, ...held];
  const rows: CommonCell[][] = [];
  let hasRoom = false;
  for (const cell of cells) {
    if (cell.ports.length === 0) continue;
    const isWhole = isFolded || from + cell.ports.length * NUMBER + END > half;
    if (hasRoom && !isWhole) {
      rows.at(-1)!.push(cell);
      hasRoom = false;
    } else {
      rows.push([cell]);
      hasRoom = !isWhole;
    }
  }
  return { from, rows };
}
