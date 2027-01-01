import type { Gap, Way } from './crossings';
import { CROSSING_PX, END_FROM_CORNER_PX, ENDS_ACROSS_PX, ENDS_APART_PX, TABS_PX } from './measures';
import type { Join, PictureTicket } from './picture-ticket';

/** To the left or to the right. */
export type Side = -1 | 1;

const FROM_TICKET_UNDER_PX = 4;
const FROM_TICKET_OVER_PX = 5;
/** A vertical piece keeps this much of its track free at each end. */
const TRACK_END_PX = 5;
const IS_LEVEL_PX = 0.5;

/** The heights a ticket stands at; `paperPx` is how far its right side goes. */
export interface Standing {
  top: number;
  bottom: number;
  paperPx: number;
}

/** A line with its heights: level across each column, and up or down in the gutters between. */
export interface TrackedLine {
  join: Join;
  /** The side of the later ticket it leaves by, and of the earlier one it comes to. */
  leaves: Side;
  arrives: Side;
  levels: number[];
  /** Of each step from one level to the next: its gutter, and its track there; `null` where both are one. */
  steps: { gutter: number; track: number | null }[];
}

export interface TracksAsked {
  columnOf: ReadonlyMap<PictureTicket, number>;
  count: number;
  wayOf: ReadonlyMap<Join, Way>;
  /** In the order they are laid: what a later one finds taken stays. */
  joins: readonly Join[];
  standingOf: ReadonlyMap<PictureTicket, Standing>;
  /** The line of now, and the end of the oldest ticket. */
  from: number;
  to: number;
  /** The tracks each gutter has room for, where the columns stand already. */
  mostTracks?: readonly number[];
}

export const sidesOf = (from: number, to: number, count: number): { leaves: Side; arrives: Side } => {
  if (from === to) return from === count - 1 ? { leaves: -1, arrives: -1 } : { leaves: 1, arrives: 1 };
  return to > from ? { leaves: 1, arrives: -1 } : { leaves: -1, arrives: 1 };
};

/** Where lines end at the sides of tickets: far enough from the corners and from each other. */
function createEnds(standingOf: ReadonlyMap<PictureTicket, Standing>) {
  const taken = new Map<PictureTicket, Record<Side, number[]>>();
  return {
    footOf: (ticket: PictureTicket, side: Side): number => {
      const { top, bottom, paperPx } = standingOf.get(ticket)!;
      return side === 1 ? top + paperPx : bottom;
    },
    /** The free height nearest to `wanted`; `null` where the side is full. */
    take(ticket: PictureTicket, side: Side, wanted: number): number | null {
      const sides = taken.get(ticket) ?? taken.set(ticket, { [-1]: [], 1: [] } as Record<Side, number[]>).get(ticket)!;
      const least = standingOf.get(ticket)!.top + END_FROM_CORNER_PX;
      const most = this.footOf(ticket, side) - END_FROM_CORNER_PX;
      const isFree = (at: number) => at >= least && at <= most && sides[side].every((other) => Math.abs(other - at) >= ENDS_APART_PX) && sides[-side as Side].every((other) => Math.abs(other - at) >= ENDS_ACROSS_PX);
      const at = nearest(Math.min(Math.max(wanted, least), most), most - least, isFree);
      if (at !== null) sides[side].push(at);
      return at;
    },
  };
}

/** The height nearest to `wanted` and at most `reachPx` from it that `isFree`. */
function nearest(wanted: number, reachPx: number, isFree: (at: number) => boolean): number | null {
  for (let away = 0; away <= reachPx; away += 1) {
    if (isFree(wanted - away)) return wanted - away;
    if (isFree(wanted + away)) return wanted + away;
  }
  return null;
}

/** Out of the later ticket's side, along gutters, over columns only in the gaps, into the earlier one's side. O(joins · (columns + room)). */
export function trackedLines({ columnOf, count, wayOf, joins, standingOf, from: top, to: bottom, mostTracks }: TracksAsked): { lines: TrackedLine[]; tracks: number[] } {
  const ends = createEnds(standingOf);
  const taken: { from: number; to: number }[][][] = Array.from({ length: count + 1 }, () => []);
  const passedAt = new Map<Gap, number[]>();

  const levelIn = (gap: Gap, later: PictureTicket): number | null => {
    const passed = passedAt.get(gap) ?? passedAt.set(gap, []).get(gap)!;
    const least = gap.newer ? standingOf.get(gap.newer)!.bottom + (gap.newer.hasTabs ? TABS_PX : 0) + FROM_TICKET_OVER_PX : top;
    const most = gap.older ? standingOf.get(gap.older)!.top - FROM_TICKET_UNDER_PX : bottom;
    const wanted = Math.min(Math.max(standingOf.get(later)!.bottom - END_FROM_CORNER_PX, least), most);
    const at = least > most ? null : nearest(wanted, most - least, (level) => level >= least && level <= most && passed.every((other) => Math.abs(other - level) >= CROSSING_PX - 1));
    if (at !== null) passed.push(at);
    return at;
  };

  const trackIn = (gutter: number, one: number, other: number): number | null => {
    const piece = { from: Math.min(one, other) - TRACK_END_PX, to: Math.max(one, other) + TRACK_END_PX };
    const tracks = taken[gutter]!;
    const free = tracks.findIndex((track) => track.every((each) => each.from >= piece.to || each.to <= piece.from));
    const track = free < 0 ? tracks.length : free;
    if (mostTracks && track >= mostTracks[gutter]!) return null;
    (tracks[track] ??= []).push(piece);
    return track;
  };

  const lineOf = (join: Join, through: readonly Gap[]): TrackedLine | null => {
    const { later, earlier } = join;
    const [from, to] = [columnOf.get(later)!, columnOf.get(earlier)!];
    const { leaves, arrives } = sidesOf(from, to, count);
    const passing: number[] = [];
    for (const gap of through) {
      const level = levelIn(gap, later);
      if (level === null) return null;
      passing.push(level);
    }
    const [laterStands, earlierStands] = [standingOf.get(later)!, standingOf.get(earlier)!];
    const shared = Math.min(ends.footOf(later, leaves), ends.footOf(earlier, arrives)) - END_FROM_CORNER_PX;
    const isBeside = from !== to && passing.length === 0 && shared >= Math.max(laterStands.top, earlierStands.top) + END_FROM_CORNER_PX;
    const start = ends.take(later, leaves, passing[0] ?? (isBeside ? shared : laterStands.bottom - END_FROM_CORNER_PX));
    if (start === null) return null;
    const end = ends.take(earlier, arrives, passing.at(-1) ?? (isBeside ? start : earlierStands.top + END_FROM_CORNER_PX));
    if (end === null) return null;
    const levels = [start, ...passing, end];
    const steps: TrackedLine['steps'] = [];
    let gutter = leaves === 1 ? from + 1 : from;
    for (let at = 0; at + 1 < levels.length; at += 1, gutter += leaves) {
      const [one, other] = [levels[at]!, levels[at + 1]!];
      if (Math.abs(one - other) <= IS_LEVEL_PX) {
        levels[at + 1] = one;
        steps.push({ gutter, track: null });
        continue;
      }
      const track = trackIn(gutter, one, other);
      if (track === null) return null;
      steps.push({ gutter, track });
    }
    return { join, leaves, arrives, levels, steps };
  };

  const lines = joins.flatMap((join) => {
    const way = wayOf.get(join)!;
    return way.kind === 'aside' ? (lineOf(join, way.through) ?? []) : [];
  });
  return { lines, tracks: taken.map(({ length }) => length) };
}
