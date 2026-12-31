import type { PartPlace, ScopeLine } from '@/shared/contract/tickets';
import { keyOf } from '@/shared/lib/tickets/relations/place-key';

/** What the picture is measured in, all in px. */
export const PICTURE = {
  padTop: 16, head: 20, headGap: 8, padBottom: 16,
  name: 20, track: 20, boxPad: 4,
  endMin: 32, entry: 12, endPad: 8,
  gapFrom: 8, gapTo: 6, extra: 30,
  tagLeft: 12, tag: 16, wireStart: 34, wireStub: 10, wireBack: 30,
  arrowGap: 4, arrow: 9, arrowChosen: 11,
  trackWidth: 168,
} as const;

/** The space between the two columns; the narrow one under the page's `wide` line. */
export const GUTTER = { narrow: 96, wide: 168 } as const;

const TOP = PICTURE.padTop + PICTURE.head + PICTURE.headGap;

export interface PlacedBox {
  place: PartPlace;
  y: number;
  height: number;
  /** Which of the numbered lines leave from it or arrive at it, from 0. */
  lines: number[];
}

export interface PlacedLine {
  /** Where it leaves on the left, and arrives on the right. */
  y1: number;
  y2: number;
}

export interface PlacedPicture {
  scopes: PlacedBox[];
  changed: PlacedBox[];
  lines: PlacedLine[];
  /** The weaker line that is opened, with the boxes it alone brings. */
  weaker: (PlacedLine & { scope: PlacedBox | null; changed: PlacedBox | null }) | null;
  height: number;
}

type Ends = Pick<ScopeLine, 'from' | 'to'>;

/** One group for each distinct place, in the order of its first line. */
function byPlace(lines: readonly Ends[], end: 'from' | 'to') {
  const groups = new Map<string, { place: PartPlace; lines: number[] }>();
  lines.forEach((line, at) => {
    const key = keyOf(line[end]);
    const group = groups.get(key);
    if (group) group.lines.push(at);
    else groups.set(key, { place: line[end], lines: [at] });
  });
  return [...groups.values()];
}

/**
 * Where everything in the picture stands. The same lines always get the same places: nothing here is measured,
 * timed or drawn by chance. `hasWeaker` keeps the room of a weaker line, so that opening one moves nothing below.
 */
export function placePicture(lines: readonly Ends[], { opened = null, hasWeaker }: { opened?: Ends | null; hasWeaker: boolean }): PlacedPicture {
  const { boxPad, name, track, gapFrom, gapTo, endMin, entry, endPad, extra, padBottom } = PICTURE;
  const leaves: number[] = [];
  const arrives: number[] = [];

  let next = TOP;
  const scopes = byPlace(lines, 'from').map((group): PlacedBox => {
    const y = next;
    const height = 2 * boxPad + name + track * group.lines.length;
    group.lines.forEach((line, at) => {
      leaves[line] = y + boxPad + name + track * at + track / 2;
    });
    next += height + gapFrom;
    return { ...group, y, height };
  });

  let floor = TOP;
  const changed = byPlace(lines, 'to')
    .map((group) => {
      const sorted = group.lines.toSorted((one, other) => leaves[one]! - leaves[other]!);
      const wish = sorted.reduce((sum, line) => sum + leaves[line]!, 0) / sorted.length;
      return { place: group.place, lines: sorted, wish, height: Math.max(endMin, entry * sorted.length + endPad) };
    })
    .toSorted((one, other) => one.wish - other.wish || one.lines[0]! - other.lines[0]!)
    .map(({ wish, ...box }): PlacedBox => {
      const y = Math.max(floor, Math.round(wish - box.height / 2));
      floor = y + box.height + gapTo;
      box.lines.forEach((line, at) => {
        arrives[line] = y + box.height / 2 + (at - (box.lines.length - 1) / 2) * entry;
      });
      return { ...box, y };
    });

  const foot = Math.max(next - gapFrom, floor - gapTo);
  return {
    scopes,
    changed,
    lines: lines.map((_, at) => ({ y1: leaves[at]!, y2: arrives[at]! })),
    weaker: opened && placeWeaker(opened, scopes, changed, foot + gapTo),
    height: foot + (hasWeaker ? gapTo + extra : 0) + padBottom,
  };
}

function placeWeaker({ from, to }: Ends, scopes: readonly PlacedBox[], changed: readonly PlacedBox[], seat: number): PlacedPicture['weaker'] {
  const { boxPad, name, extra } = PICTURE;
  const scope = scopes.find(({ place }) => keyOf(place) === keyOf(from));
  const end = changed.find(({ place }) => keyOf(place) === keyOf(to));
  const seated = (place: PartPlace): PlacedBox => ({ place, y: seat, height: extra, lines: [] });
  return {
    y1: scope ? scope.y + boxPad + name / 2 : seat + extra / 2,
    y2: end ? end.y + end.height / 2 : seat + extra / 2,
    scope: scope ? null : seated(from),
    changed: end ? null : seated(to),
  };
}

/** The line's way through the space between the columns. A numbered one leaves room for its number. */
export function wireOf({ y1, y2 }: PlacedLine, gutter: number, isNumbered: boolean): string {
  const { wireStart, wireStub, wireBack, arrowGap, arrow } = PICTURE;
  const end = gutter - arrowGap - arrow;
  const reach = (end - wireStart) / 2;
  const start = isNumbered ? `M0 ${y1}H${wireStub}M${wireBack} ${y1}H${wireStart}` : `M0 ${y1}H${wireStart}`;
  return `${start}C${wireStart + reach} ${y1} ${end - reach} ${y2} ${end} ${y2}`;
}
