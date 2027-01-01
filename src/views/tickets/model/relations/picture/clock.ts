import { clearIn, filledIn, type Gap } from './crossings';
import { ARROW_GAP_PX, CROSSING_PX, FAR_ROW_PX } from './measures';
import type { PictureTicket } from './picture-ticket';

const HOUR_MS = 3_600_000;
const MIDNIGHT_PX = 8;
/** Between the line of now and numbers over the newest ticket of a column. */
const UNDER_NOW_PX = 4;

/** How far below its top the picture stands at a moment: the order is exact, the length is what the words need. */
export interface Clock {
  heightPx: number;
  /** By how much an empty hour is stretched. */
  rate: number;
  belowTop: (atMs: number) => number;
  momentAt: (belowTopPx: number) => number;
}

export interface ClockAsked {
  tickets: readonly PictureTicket[];
  gaps: readonly Gap[];
  /** The moment at the top. */
  topMs: number;
  rate: number;
  leastHeightOf: (ticket: PictureTicket) => number;
  /** The same number for two moments of one day. */
  dayOf: (atMs: number) => number;
  /** What stands already, and where: nothing down to `downToMs` moves. */
  standing?: { clock: Clock; downToMs: number };
}

/** Least distances between moments, each from the earlier one: the middle of the highest and the lowest way to keep them all. O(n log n). */
export function clockOf({ tickets, gaps, topMs, rate, leastHeightOf, dayOf, standing }: ClockAsked): Clock {
  const moments = [...new Set([topMs, ...tickets.flatMap(({ beganMs, endedMs }) => [beganMs, endedMs])])].sort((one, other) => other - one);
  const indexOf = new Map(moments.map((atMs, index) => [atMs, index]));
  const above: [index: number, px: number][][] = moments.map(() => []);
  const below: [index: number, px: number][][] = moments.map(() => []);
  const keepApart = (newerMs: number, olderMs: number, px: number) => {
    const [newer, older] = [indexOf.get(newerMs)!, indexOf.get(olderMs)!];
    above[older]!.push([newer, px]);
    below[newer]!.push([older, px]);
  };
  for (let index = 1; index < moments.length; index += 1) {
    const [newer, older] = [moments[index - 1]!, moments[index]!];
    const empty = Math.min(2 + ((newer - older) / HOUR_MS) * rate, 30 + rate / 2);
    keepApart(newer, older, empty + (dayOf(newer) === dayOf(older) ? 0 : MIDNIGHT_PX));
  }
  for (const ticket of tickets) keepApart(ticket.endedMs, ticket.beganMs, leastHeightOf(ticket));
  for (const gap of gaps) {
    const { older, newer, passing, hasArrow } = gap;
    if (older && !newer && gap.hasRowOver && older.endedMs < topMs) keepApart(topMs, older.endedMs, FAR_ROW_PX + UNDER_NOW_PX);
    if (!older || !newer) continue;
    const clear = clearIn(gap);
    keepApart(newer.beganMs, older.endedMs, Math.max(filledIn(gap), hasArrow ? ARROW_GAP_PX : 0, passing.length > 0 ? clear.underNewer + clear.overOlder + (passing.length - 1) * CROSSING_PX : 0));
  }
  const fixed = (index: number): number | null => (standing && moments[index]! >= standing.downToMs ? standing.clock.belowTop(moments[index]!) : null);
  const highest = moments.map(() => 0);
  for (let index = 0; index < moments.length; index += 1) highest[index] = fixed(index) ?? above[index]!.reduce((px, [newer, apart]) => Math.max(px, highest[newer]! + apart), 0);
  const heightPx = highest.at(-1)!;
  const lowest = moments.map(() => heightPx);
  for (let index = moments.length - 1; index >= 0; index -= 1) lowest[index] = fixed(index) ?? below[index]!.reduce((px, [older, apart]) => Math.min(px, lowest[older]! - apart), heightPx);
  const at = highest.map((px, index) => (px + lowest[index]!) / 2);
  return { heightPx, rate, belowTop: (atMs) => between(moments, at, atMs, 'falls'), momentAt: (px) => between(at, moments, px, 'rises') };
}

/** The value beside `key`, by a straight line between its neighbours; outside of them, that of the last one. */
function between(keys: readonly number[], values: readonly number[], key: number, keysGo: 'rises' | 'falls'): number {
  const isPast = (one: number) => (keysGo === 'rises' ? one > key : one < key);
  if (!isPast(keys.at(-1)!)) return values.at(-1)!;
  let from = 0;
  let to = keys.length - 1;
  if (isPast(keys[0]!)) return values[0]!;
  while (to - from > 1) {
    const middle = (from + to) >> 1;
    if (isPast(keys[middle]!)) to = middle;
    else from = middle;
  }
  const share = (key - keys[from]!) / (keys[to]! - keys[from]! || 1);
  return values[from]! + (values[to]! - values[from]!) * share;
}
