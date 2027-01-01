import { PASSING_AN_ARROW_PX, PASSING_PX, TABS_PX } from './measures';
import type { Join, PictureTicket } from './picture-ticket';

const FROM_TABS_PX = 5;

/** A stretch of a column with no ticket in it, where lines can pass. */
export interface Gap {
  older: PictureTicket | null;
  newer: PictureTicket | null;
  fromMs: number;
  toMs: number;
  /** The joins that pass here, one way or the other. */
  passing: Join[];
  /** An arrow drops straight down through it. */
  hasArrow: boolean;
}

/** What a line that passes keeps clear under the newer ticket, and over the older one. */
export function clearIn({ newer, hasArrow }: Pick<Gap, 'newer' | 'hasArrow'>): { underNewer: number; overOlder: number } {
  const px = hasArrow ? PASSING_AN_ARROW_PX : PASSING_PX;
  return { underNewer: newer?.hasTabs ? Math.max(px, TABS_PX + FROM_TABS_PX) : px, overOlder: px };
}

/** How a line leads from the later ticket to the earlier one. */
export type Way =
  /** Straight down: nothing stands between the two. */
  | { kind: 'down' }
  /** Out of one side, through these gaps, into the facing side. */
  | { kind: 'aside'; through: Gap[] }
  | { kind: 'none' };

export interface Crossings {
  /** Of each column, the oldest first. */
  gaps: Gap[][];
  wayOf: ReadonlyMap<Join, Way>;
}

/** Where each line passes the columns between its ends: in the gap nearest to when the later ticket began. O(n log n + joins · n). */
export function crossingsOf(columnOf: ReadonlyMap<PictureTicket, number>, count: number, joins: readonly Join[]): Crossings {
  const rows: PictureTicket[][] = Array.from({ length: count }, () => []);
  for (const [ticket, column] of columnOf) rows[column]!.push(ticket);
  const gaps = rows.map((row) => {
    row.sort((one, other) => one.beganMs - other.beganMs);
    return Array.from({ length: row.length + 1 }, (_, at): Gap => {
      const [older, newer] = [row[at - 1] ?? null, row[at] ?? null];
      return { older, newer, fromMs: older?.endedMs ?? -Infinity, toMs: newer?.beganMs ?? Infinity, passing: [], hasArrow: false };
    });
  });
  const wayOf = new Map<Join, Way>();
  for (const join of joins) {
    const { later, earlier } = join;
    const [from, to] = [columnOf.get(later)!, columnOf.get(earlier)!];
    const between = from === to ? gaps[to]!.find((gap) => gap.older === earlier && gap.newer === later) : undefined;
    if (between) {
      between.hasArrow = true;
      wayOf.set(join, { kind: 'down' });
      continue;
    }
    const through: Gap[] = [];
    const step = to > from ? 1 : -1;
    for (let column = from + step; from !== to && column !== to; column += step) {
      const nearest = nearestGap(gaps[column]!, later, earlier);
      if (nearest) through.push(nearest);
    }
    const passed = Math.max(0, Math.abs(to - from) - 1);
    if (through.length < passed) {
      wayOf.set(join, { kind: 'none' });
      continue;
    }
    for (const gap of through) gap.passing.push(join);
    wayOf.set(join, { kind: 'aside', through });
  }
  return { gaps, wayOf };
}

function nearestGap(gaps: readonly Gap[], later: PictureTicket, earlier: PictureTicket): Gap | null {
  let nearest: Gap | null = null;
  let least = Infinity;
  for (const gap of gaps) {
    if (gap.toMs <= earlier.beganMs || gap.fromMs >= later.endedMs) continue;
    const away = Math.abs(Math.min(Math.max(later.beganMs, gap.fromMs), gap.toMs) - later.beganMs);
    if (away < least) {
      least = away;
      nearest = gap;
    }
  }
  return nearest;
}
