import { clockOf, type Clock } from './clock';
import { columnsBelow, columnsOf } from './columns';
import { crossingsOf, type Crossings } from './crossings';
import { downArrowX, farEndsOf, NO_FAR_ENDS, type FarEnd, type FarEnds } from './far-ends';
import { roundedPath, type Point } from './line-path';
import { sidesOf, trackedLines, type Standing, type TrackedLine } from './line-tracks';
import * as px from './measures';
import { leastHeight, paperOf, type Form, type Measure } from './paper';
import { joinsInReach, nearJoins } from './near-joins';
import { byNewest, type Beyond, type Join, type PictureTicket } from './picture-ticket';
import { titledColumns, titledTickets } from './titled';

/** Where the arrow of a line stands from the edge it points at. */
const ARROW_FROM_EDGE_PX = 1;
const LINE_FROM_EDGE_PX = 3;
/** The widths hang on the tracks and the tracks on the heights the widths make; they agree after two or three. */
const MOST_TRIES = 4;
const STRETCH_STEPS = 20;
const MOST_RATE = 300;
/** Fewer tickets are not spread over the window. */
const LEAST_TO_STRETCH = 4;

export interface PictureFrame {
  widthPx: number;
  /** What the window shows of the picture at once. */
  heightPx: number;
  hasStrip: boolean;
  /** Wider where the numbers have five digits. */
  stubPx: number;
  measure: Measure;
  dayOf: (atMs: number) => number;
}

export interface PictureAsked extends PictureFrame {
  tickets: readonly PictureTicket[];
  joins: readonly Join[];
  /** What leads to a ticket that is not in it. */
  beyond: readonly Beyond[];
  /** Those nobody took, which stand over the line of now. */
  untaken: readonly string[];
  topMs: number;
}

export interface PlacedTicket {
  ticket: PictureTicket;
  form: Form;
  /** Slim ones stand in columns of their own, after the others. */
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
  paperPx: number;
  titleLines: number;
  /** The numbers under it and over it, in the place of lines that would be too long. */
  farOut: readonly FarEnd[];
  farInto: readonly FarEnd[];
  /** A line drops straight down from it, or onto it. */
  hasLineUnder: boolean;
  hasLineOver: boolean;
}

export interface PlacedLine {
  join: Join;
  path: string;
  /** Of its arrow, and where it points: right, down or left. */
  arrow: { x: number; y: number; turn: 0 | 90 | 180 };
  /** The edge of the earlier ticket it comes to. */
  bite: Point;
  points: readonly Point[];
  top: number;
  bottom: number;
}

export interface PlacedUntaken {
  number: string;
  column: number;
  x: number;
  y: number;
  width: number;
}

export interface PictureLayout {
  width: number;
  height: number;
  topMs: number;
  /** The height of the line of now. */
  nowPx: number;
  clock: Clock;
  /** The newest first, whatever its column. */
  tickets: readonly PlacedTicket[];
  /** In the order they are painted: where two cross, the longer one breaks. */
  lines: readonly PlacedLine[];
  untaken: readonly PlacedUntaken[];
  stubPx: number;
  /** Where the slim tickets begin; `null` where there are none. */
  slimX: number | null;
  /** What a page of older tickets has to keep. */
  columns: Columns;
}

interface Columns {
  titled: ReadonlyMap<PictureTicket, number>;
  titledCount: number;
  slim: ReadonlyMap<PictureTicket, number>;
  slimCount: number;
  form: 'wide' | 'narrow';
  widthPx: number;
  tracks: readonly number[];
  /** Those with a line. */
  joins: readonly Join[];
  far: FarEnds;
}

const byBeginning = (one: PictureTicket, other: PictureTicket) => other.beganMs - one.beganMs || byNewest(one.number, other.number);

const roomOf = ({ widthPx, hasStrip }: PictureFrame) => widthPx - px.RULER_PX - px.RIGHT_ROOM_PX - (hasStrip ? px.STRIP_ROOM_PX : 0);
const gutterPx = (tracks: number, gutter: number) => (gutter === 0 && tracks === 0 ? 0 : px.GUTTER_PX + Math.max(0, tracks - 1) * px.TRACK_PX);

function columnWidth(roomPx: number, titledCount: number, slimCount: number, tracks: readonly number[]): number {
  const gutters = tracks.reduce((sum, each, gutter) => sum + gutterPx(each, gutter), 0);
  return Math.max(px.LEAST_COLUMN_PX, Math.min(px.MOST_COLUMN_PX, (roomPx - slimCount * px.SLIM_PITCH_PX - gutters) / titledCount));
}

const columnsApart = (columnOf: ReadonlyMap<PictureTicket, number>, { later, earlier }: Join) => Math.abs(columnOf.get(later)! - columnOf.get(earlier)!);

const linesOfEach = (joins: readonly Join[], beyond: readonly Beyond[]): ReadonlyMap<PictureTicket, number> => {
  const linesOf = new Map<PictureTicket, number>();
  const add = (ticket: PictureTicket, lines: number) => linesOf.set(ticket, (linesOf.get(ticket) ?? 0) + lines);
  for (const { later, earlier, lines } of joins) for (const end of [later, earlier]) add(end, lines);
  for (const { ticket, lines } of beyond) add(ticket, lines);
  return linesOf;
};

/** The picture of one page of tickets. Two that ran at once never share a column, and no line leads over a ticket. */
export function layOutPicture(asked: PictureAsked): PictureLayout {
  const { tickets, joins, beyond, hasStrip } = asked;
  const roomPx = roomOf(asked);
  // Of a large set only those that say something of others keep a title.
  const linesOf = linesOfEach(joins, beyond);
  const mayKeep = hasStrip && linesOf.size > 0 ? tickets.filter((ticket) => ticket.isOpen || linesOf.has(ticket)) : tickets;
  const kept = titledTickets(mayKeep, linesOf, titledColumns(tickets, roomPx));
  const hasTitle = (ticket: PictureTicket) => kept.has(ticket);
  const titledJoins = joins.filter(({ later, earlier }) => hasTitle(later) && hasTitle(earlier)).toSorted(newestFirst);
  const withTitle = tickets.filter(hasTitle);
  const slim = columnsOf(tickets.filter((ticket) => !hasTitle(ticket)), []);
  const first = columnsOf(withTitle, titledJoins, 'first-only');
  const oneTrack = Array.from({ length: first.count + 1 }, () => 1);
  const widthWith = (tracks: readonly number[]) => columnWidth(roomPx, first.count, slim.count, tracks);
  const columnsWith = (columnOf: ReadonlyMap<PictureTicket, number>, near: readonly Join[], form: 'wide' | 'narrow'): Columns => ({
    titled: columnOf, titledCount: first.count, slim: slim.columnOf, slimCount: slim.count, form, widthPx: widthWith(oneTrack), tracks: oneTrack, joins: near.toSorted(nearestFirst(columnOf)), far: farEndsOf(without(joins, near), beyond, hasTitle),
  });
  const draw = (form: 'wide' | 'narrow'): PictureLayout => {
    let near = joinsInReach(titledJoins, drawPicture(asked, columnsWith(first.columnOf, titledJoins, form)));
    const { columnOf } = columnsOf(withTitle, near);
    for (;;) {
      let columns = columnsWith(columnOf, near, form);
      let drawn = drawPicture(asked, columns);
      for (let attempt = 1; attempt < MOST_TRIES && drawn.tracks.join() !== columns.tracks.join(); attempt += 1) {
        columns = { ...columns, tracks: drawn.tracks, widthPx: widthWith(drawn.tracks) };
        drawn = drawPicture(asked, columns);
      }
      // A line never comes back, so this ends.
      const still = nearJoins(near, { ...drawn, columnOf });
      if (still.length === near.length) {
        // A gutter without a line has room for one.
        const tracks = drawn.tracks.map((each, gutter) => (gutter === 0 ? each : Math.max(1, each)));
        return placedAt(asked, { ...columns, tracks, widthPx: widthWith(tracks) }, { ...drawn, tracks });
      }
      near = still;
    }
  };
  const wide = widthWith(oneTrack) >= px.WIDE_FORM_PX ? draw('wide') : null;
  return wide && wide.columns.widthPx >= px.WIDE_FORM_PX ? wide : draw('narrow');
}

/** The same picture with a page of older tickets under it: nothing above the end of the oldest one moves, so a join between the two is told by numbers. */
export function layOutBelow(asked: PictureAsked, above: PictureLayout): PictureLayout {
  const { columns } = above;
  const older = new Set(asked.tickets.filter((ticket) => !columns.titled.has(ticket) && !columns.slim.has(ticket)));
  if (older.size === 0) return above;
  const joins = asked.joins.filter(({ later, earlier }) => older.has(later) || older.has(earlier));
  const beyond = asked.beyond.filter(({ ticket }) => older.has(ticket));
  const linesOf = linesOfEach(joins, beyond);
  const kept = titledTickets([...older].filter((ticket) => linesOf.has(ticket) || !asked.hasStrip), linesOf, columns.titledCount, [...columns.titled.keys()]);
  const withTitle = [...older].filter((ticket) => kept.has(ticket));
  const titledJoins = joins.filter(({ later, earlier }) => kept.has(later) && kept.has(earlier)).toSorted(newestFirst);
  const slim = columnsBelow(columns.slim, [...older].filter((ticket) => !kept.has(ticket)), [], columns.slimCount);
  const downToMs = Math.min(...[...columns.titled.keys(), ...columns.slim.keys()].map(({ endedMs }) => endedMs));
  const standing = { clock: above.clock, downToMs };
  const columnsUnder = (near: readonly Join[]) => columnsBelow(columns.titled, withTitle, near, columns.titledCount).columnOf;
  const grownWith = (titled: ReadonlyMap<PictureTicket, number>, near: readonly Join[]): Columns => {
    const far = farEndsOf(without(joins, near), beyond, (ticket) => kept.has(ticket));
    return { ...columns, titled, slim: slim.columnOf, slimCount: slim.count, joins: [...columns.joins, ...near.toSorted(nearestFirst(titled))], far: { out: new Map([...columns.far.out, ...far.out]), into: new Map([...columns.far.into, ...far.into]) } };
  };
  let near = joinsInReach(titledJoins, drawPicture(asked, grownWith(columnsUnder(titledJoins), titledJoins), standing));
  const columnOf = columnsUnder(near);
  for (;;) {
    const grown = grownWith(columnOf, near);
    const drawn = drawPicture(asked, grown, standing);
    const still = nearJoins(near, { ...drawn, columnOf });
    if (still.length === near.length) return placedAt(asked, grown, drawn);
    near = still;
  }
}

const without = (joins: readonly Join[], near: readonly Join[]): Join[] => {
  const drawn = new Set(near);
  return joins.filter((join) => !drawn.has(join));
};

const newestFirst = (one: Join, other: Join) => byBeginning(one.later, other.later) || byBeginning(one.earlier, other.earlier);

/** Lines between near columns take their places first. */
const nearestFirst = (columnOf: ReadonlyMap<PictureTicket, number>) => (one: Join, other: Join) => columnsApart(columnOf, one) - columnsApart(columnOf, other) || newestFirst(one, other);

export const lengthOf = ({ points }: Pick<PlacedLine, 'points'>): number => points.slice(1).reduce((px, [x, y], at) => px + Math.abs(x - points[at]![0]) + Math.abs(y - points[at]![1]), 0);

const longestFirst = (one: PlacedLine, other: PlacedLine) => lengthOf(other) - lengthOf(one) || newestFirst(one.join, other.join);

interface Drawn {
  clock: Clock;
  crossings: Crossings;
  standingOf: ReadonlyMap<PictureTicket, Standing & { titleLines: number }>;
  lines: readonly TrackedLine[];
  tracks: readonly number[];
}

const aboveNow = (untakenRows: number) => px.ABOVE_NOW_PX + (untakenRows === 0 ? 0 : untakenRows * px.UNTAKEN_HEIGHT_PX + (untakenRows - 1) * px.COLUMN_GAP_PX + px.UNTAKEN_BELOW_PX);

function untakenPlaces({ untaken, ...frame }: PictureAsked, columnPx: number): { perRow: number; widthPx: number; rows: number } {
  const roomPx = roomOf(frame);
  const widthPx = Math.min(roomPx, Math.max(px.WIDE_FORM_PX, Math.min(px.MOST_UNTAKEN_PX, columnPx)));
  const perRow = Math.max(1, Math.floor((roomPx + px.GUTTER_PX) / (widthPx + px.GUTTER_PX)));
  return { perRow, widthPx, rows: Math.ceil(untaken.length / perRow) };
}

function drawPicture(asked: PictureAsked, columns: Columns, standing?: { clock: Clock; downToMs: number }): Drawn {
  const { tickets, topMs, dayOf, measure, stubPx } = asked;
  const { titled, titledCount, slim, slimCount, form, widthPx, joins, far } = columns;
  const crossings = crossingsOf(titled, titledCount, joins, far);
  const slimGaps = crossingsOf(slim, slimCount, [], NO_FAR_ENDS).gaps;
  const ends = endsOf(titled, titledCount, crossings);
  const leastHeightOf = (ticket: PictureTicket) => (titled.has(ticket) ? leastHeight(form, ticket, ends.all.get(ticket)) : leastHeight('slim', ticket));
  const clockAt = (rate: number) => clockOf({ tickets, gaps: [...crossings.gaps.flat(), ...slimGaps.flat()], topMs, rate, leastHeightOf, dayOf, standing });
  const nowPx = aboveNow(untakenPlaces(asked, widthPx).rows);
  const clock = standing ? clockAt(standing.clock.rate) : stretched(clockAt, tickets.length < LEAST_TO_STRETCH ? 0 : asked.heightPx - nowPx - px.BELOW_LAST_PX);
  const standingOf = new Map(
    [...titled.keys()].map((ticket) => {
      const [top, bottom] = [nowPx + clock.belowTop(ticket.endedMs), nowPx + clock.belowTop(ticket.beganMs)];
      const paper = paperOf(ticket, form, { widthPx, heightPx: bottom - top, stubPx }, ends.right.get(ticket) ?? 0, measure);
      return [ticket, { top, bottom, ...paper }];
    }),
  );
  const { lines, tracks } = trackedLines({ columnOf: titled, count: titledCount, wayOf: crossings.wayOf, joins, standingOf, from: nowPx, to: nowPx + clock.heightPx, mostTracks: standing ? columns.tracks : undefined });
  return { clock, crossings, standingOf, lines, tracks: standing ? columns.tracks : tracks.slice(0, titledCount + 1) };
}

/** The lowest rate by which a short picture fills the window. */
function stretched(clockAt: (rate: number) => Clock, toPx: number): Clock {
  let clock = clockAt(0);
  if (clock.heightPx >= toPx) return clock;
  let [least, most] = [0, MOST_RATE];
  for (let step = 0; step < STRETCH_STEPS; step += 1) {
    const rate = (least + most) / 2;
    const tried = clockAt(rate);
    if (tried.heightPx < toPx) {
      least = rate;
      clock = tried;
    } else most = rate;
  }
  return clock;
}

/** How many lines end at each ticket's sides, and at its right one alone. */
function endsOf(columnOf: ReadonlyMap<PictureTicket, number>, count: number, { wayOf }: Crossings): { all: Map<PictureTicket, number>; right: Map<PictureTicket, number> } {
  const ends = { all: new Map<PictureTicket, number>(), right: new Map<PictureTicket, number>() };
  const add = (of: Map<PictureTicket, number>, ticket: PictureTicket) => of.set(ticket, (of.get(ticket) ?? 0) + 1);
  for (const [{ later, earlier }, { kind }] of wayOf) {
    if (kind !== 'aside') continue;
    const { leaves, arrives } = sidesOf(columnOf.get(later)!, columnOf.get(earlier)!, count);
    for (const [ticket, side] of [[later, leaves], [earlier, arrives]] as const) {
      add(ends.all, ticket);
      if (side === 1) add(ends.right, ticket);
    }
  }
  return ends;
}

/** Everything with its place across, now that the columns have their width. */
function placedAt(asked: PictureAsked, columns: Columns, { clock, crossings, standingOf, lines, tracks }: Drawn): PictureLayout {
  const { titled, titledCount, slim, slimCount, form, widthPx, joins, far } = columns;
  const gutters: { x: number; width: number; tracks: number }[] = [];
  const columnX: number[] = [];
  let x = px.RULER_PX;
  for (let gutter = 0; gutter <= titledCount; gutter += 1) {
    const width = gutterPx(tracks[gutter] ?? 0, gutter);
    gutters.push({ x, width, tracks: tracks[gutter] ?? 0 });
    x += width;
    columnX.push(x);
    if (gutter < titledCount) x += widthPx;
  }
  const untaken = untakenPlaces(asked, widthPx);
  const nowPx = aboveNow(untaken.rows);
  const slimX = columnX[titledCount]!;
  const straight = joins.filter((join) => crossings.wayOf.get(join)!.kind === 'down');
  const [linedUnder, linedOver] = [new Set(straight.map(({ later }) => later)), new Set(straight.map(({ earlier }) => earlier))];
  const placed = [
    ...[...titled].map(([ticket, column]): PlacedTicket => {
      const { top, bottom, paperPx, titleLines } = standingOf.get(ticket)!;
      return { ticket, form, column, x: columnX[column]!, y: top, width: widthPx, height: bottom - top, paperPx, titleLines, farOut: far.out.get(ticket) ?? [], farInto: far.into.get(ticket) ?? [], hasLineUnder: linedUnder.has(ticket), hasLineOver: linedOver.has(ticket) };
    }),
    ...[...slim].map(([ticket, column]): PlacedTicket => {
      const y = nowPx + clock.belowTop(ticket.endedMs);
      const height = nowPx + clock.belowTop(ticket.beganMs) - y;
      return { ticket, form: 'slim', column: titledCount + column, x: slimX + column * px.SLIM_PITCH_PX, y, width: px.SLIM_PX, height, paperPx: height, titleLines: 0, farOut: [], farInto: [], hasLineUnder: false, hasLineOver: false };
    }),
  ].sort((one, other) => byBeginning(one.ticket, other.ticket));
  const placeOf = new Map(placed.map((each) => [each.ticket, each]));
  const down = straight.map((join) => lineDown(join, placeOf.get(join.later)!, placeOf.get(join.earlier)!));
  const right = Math.max(0, ...placed.map((each) => each.x + each.width)) + px.RIGHT_ROOM_PX + (asked.hasStrip ? px.STRIP_ROOM_PX : 0);
  return {
    width: Math.max(asked.widthPx, right),
    height: nowPx + clock.heightPx + px.BELOW_LAST_PX,
    topMs: asked.topMs,
    nowPx,
    clock,
    tickets: placed,
    slimX: slimCount > 0 ? slimX : null,
    lines: [...down, ...lines.map((line) => lineAside(line, placeOf.get(line.join.later)!, placeOf.get(line.join.earlier)!, gutters))].sort(longestFirst),
    untaken: asked.untaken.map((number, at) => ({ number, column: at % untaken.perRow, x: (columnX[0] ?? px.RULER_PX) + (at % untaken.perRow) * (untaken.widthPx + px.GUTTER_PX), y: px.UNTAKEN_BELOW_PX / 2 - 1 + Math.floor(at / untaken.perRow) * (px.UNTAKEN_HEIGHT_PX + px.COLUMN_GAP_PX), width: untaken.widthPx })),
    stubPx: asked.stubPx,
    columns: { ...columns, slimCount },
  };
}

function lineDown(join: Join, later: PlacedTicket, earlier: PlacedTicket): PlacedLine {
  const x = later.x + downArrowX(later.width, later.form === 'wide' ? 'wide' : 'narrow');
  const points: Point[] = [[x, later.y + later.paperPx], [x, earlier.y - LINE_FROM_EDGE_PX]];
  return { join, path: roundedPath(points), points, arrow: { x, y: earlier.y - ARROW_FROM_EDGE_PX, turn: 90 }, bite: [x, earlier.y], top: points[0]![1], bottom: earlier.y };
}

function lineAside({ join, leaves, arrives, levels, steps }: TrackedLine, later: PlacedTicket, earlier: PlacedTicket, gutters: readonly { x: number; width: number; tracks: number }[]): PlacedLine {
  const points: Point[] = [[leaves === 1 ? later.x + later.width : later.x, levels[0]!]];
  steps.forEach(({ gutter, track }, at) => {
    if (track === null) return;
    const { x, width, tracks } = gutters[gutter]!;
    const trackX = x + width / 2 + (track - (tracks - 1) / 2) * px.TRACK_PX;
    points.push([trackX, levels[at]!], [trackX, levels[at + 1]!]);
  });
  const end = levels.at(-1)!;
  const edge = arrives === 1 ? earlier.x + earlier.width : earlier.x;
  points.push([edge + arrives * LINE_FROM_EDGE_PX, end]);
  const heights = points.map(([, y]) => y);
  return { join, path: roundedPath(points), points, arrow: { x: edge + arrives * ARROW_FROM_EDGE_PX, y: end, turn: arrives === 1 ? 180 : 0 }, bite: [edge, end], top: Math.min(...heights), bottom: Math.max(...heights) };
}
