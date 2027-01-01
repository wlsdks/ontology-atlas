import { describe, expect, it } from 'vitest';

import { lengthOf, type PictureLayout, type PlacedLine, type PlacedTicket } from './layout';
import { createPictureLayouts } from './layouts-of-pages';
import { farRow, farRowTop, tabsX } from './far-ends';
import { ENDS_ACROSS_PX, FAR_ROW_PX, MOST_LINE_PX, PASSING_PX, TAB_PITCH_PX, TABS_PX } from './measures';
import { ranAtOnce } from './picture-ticket';
import type { PictureFrame } from './layout';
import { busyPage, frame, page, threeDays, ticket } from './picture.fixture';

const layOut = (...[pages, given = frame()]: Parameters<ReturnType<typeof createPictureLayouts>> | [Parameters<ReturnType<typeof createPictureLayouts>>[0]]) => createPictureLayouts()(pages, given);
const placeOf = (layout: PictureLayout, number: number) => layout.tickets.find((each) => each.ticket.number === `T-${number}`)!;
/** Of the gap a line leaves in one under it. */
const HALF_BREAK_PX = 3.75;
/** From where a line ends to the ticket, which its arrow covers. */
const ARROW_PX = 3;
const columnKey = ({ column }: PlacedTicket) => column;

/** What a ticket covers: its paper, its stub, and what hangs under it. */
const painted = ({ ticket: { hasTabs }, form, x, y, width, height, paperPx }: PlacedTicket) => [
  { left: x, right: x + width, top: y, bottom: y + paperPx },
  { left: x, right: x + (form === 'narrow' ? 12 : 42), top: y, bottom: y + height },
  ...(hasTabs && form !== 'slim' ? [{ left: x + 60, right: x + 70, top: y + paperPx, bottom: y + paperPx + TABS_PX }] : []),
];

function crossedBy(layout: PictureLayout): string[] {
  const boxes = layout.tickets.flatMap((each) => painted(each).map((box) => ({ ...box, number: each.ticket.number })));
  return layout.lines.flatMap(({ join, points }) => points.slice(1).flatMap(([x, y], at) => {
    const [fromX, fromY] = points[at]!;
    const piece = { left: Math.min(x, fromX) + 0.5, right: Math.max(x, fromX) - 0.5, top: Math.min(y, fromY) + 0.5, bottom: Math.max(y, fromY) - 0.5 };
    const isLevel = Math.abs(y - fromY) < 1;
    return boxes
      .filter((box) => (isLevel ? piece.left < box.right && piece.right > box.left && y > box.top && y < box.bottom : x > box.left && x < box.right && piece.top < box.bottom && piece.bottom > box.top))
      .map(({ number }) => `${join.later.number} to ${join.earlier.number} over ${number}`);
  }));
}

type Box = Record<'left' | 'right' | 'top' | 'bottom', number>;

const boxesOf = (layout: PictureLayout) => layout.tickets.flatMap((each) => painted(each).slice(0, 2).map((box) => ({ ...box, number: each.ticket.number })));

/** The least distance of a line from the paper and the stub of every ticket it does not end at. */
function nearestPassed(layout: PictureLayout): number {
  const boxes = boxesOf(layout);
  return Math.min(...layout.lines.flatMap(({ join, points }) => points.slice(1).flatMap(([x, y], at) => {
    const [fromX, fromY] = points[at]!;
    return boxes.filter(({ number }) => number !== join.later.number && number !== join.earlier.number).map((box) => Math.hypot(Math.max(0, box.left - Math.max(x, fromX), Math.min(x, fromX) - box.right), Math.max(0, box.top - Math.max(y, fromY), Math.min(y, fromY) - box.bottom)));
  })));
}

/** How far from its ends, along itself, each line is broken by one painted over it. */
function brokenAt(layout: PictureLayout): number[] {
  const pieces = ({ points }: PlacedLine) => points.slice(1).map((to, at) => ({ from: points[at]!, to, isLevel: Math.abs(points[at]![1] - to[1]) < 0.5, before: lengthOf({ points: points.slice(0, at + 1) }) }));
  const isWithin = (value: number, one: number, other: number) => value > Math.min(one, other) && value < Math.max(one, other);
  return layout.lines.flatMap((under, at) => layout.lines.slice(at + 1).flatMap((over) => pieces(under).flatMap((piece) => pieces(over).flatMap((other) => {
    if (piece.isLevel === other.isLevel) return [];
    const [level, upright] = piece.isLevel ? [piece, other] : [other, piece];
    if (!isWithin(upright.from[0], level.from[0], level.to[0]) || !isWithin(level.from[1], upright.from[1], upright.to[1])) return [];
    const along = piece.before + (piece.isLevel ? Math.abs(upright.from[0] - piece.from[0]) : Math.abs(level.from[1] - piece.from[1]));
    return [Math.min(along, lengthOf(under) - along + ARROW_PX)];
  }))));
}

/** The numbers under and over each ticket, with their arrow, where its tabs leave room. */
const rowsOf = (layout: PictureLayout, { measure, stubPx }: PictureFrame, tabs: number) => layout.tickets.flatMap(({ ticket: { number, hasTabs, isOpen }, form, x, y, width, height, paperPx, farOut, farInto, hasLineUnder, hasLineOver }) => (['out', 'into'] as const).flatMap((side) => {
  const ends = side === 'out' ? farOut : farInto;
  if (ends.length === 0 || form === 'slim') return [];
  const row = farRow({ side, ends, first: null, form, width, stubPx, isWhole: isOpen, runsOn: paperPx < height, tabs: hasTabs ? tabs : 0, hasLine: side === 'out' ? hasLineUnder : hasLineOver, measure: (text) => measure(text) * 0.88 });
  const top = y + farRowTop(side, paperPx);
  return [{ number, side, row, tabsEnd: side === 'out' && hasTabs ? x + tabsX(form, stubPx, isOpen) + row.mostTabs * TAB_PITCH_PX : -Infinity, left: x + row.wordsX, right: x + row.arrowX + 5, top, bottom: top + FAR_ROW_PX - 2 }];
}));

/** The ends of lines at each ticket's two sides. */
function endsAt(layout: PictureLayout) {
  const ends = new Map<string, { left: number[]; right: number[] }>();
  const add = (number: string, x: number, y: number) => {
    const place = layout.tickets.find((each) => each.ticket.number === number)!;
    const sides = ends.get(number) ?? ends.set(number, { left: [], right: [] }).get(number)!;
    sides[x <= place.x + place.width / 2 ? 'left' : 'right'].push(y);
  };
  for (const { join, arrow, points } of layout.lines) {
    if (arrow.turn === 90) continue;
    add(join.later.number, points[0]![0], points[0]![1]);
    add(join.earlier.number, points.at(-1)![0], points.at(-1)![1]);
  }
  return ends;
}

const SETS = [
  ['three real days at 1512', threeDays(), frame()],
  ['three real days at 840', threeDays(), frame({ widthPx: 780 })],
  ['three real days at 2400', threeDays(), frame({ widthPx: 2340 })],
  ['a few at 1512', busyPage(33, 7, { perHour: 1 }), frame()],
  ['a few at 840', busyPage(33, 7, { perHour: 1 }), frame({ widthPx: 780 })],
  ['many at 1512', busyPage(300, 3), frame({ hasStrip: true, stubPx: 54 })],
  ['many at 2400', busyPage(300, 11), frame({ widthPx: 2340, hasStrip: true, stubPx: 54 })],
  ['many more at once', busyPage(300, 5, { perHour: 30 }), frame({ hasStrip: true, stubPx: 54 })],
] as const;

describe.each(SETS)('the picture of %s', (_, tickets, given) => {
  const layout = layOut([tickets], given);

  it('has every ticket once, and none that ran at once with another in its column', () => {
    expect(layout.tickets.map((each) => each.ticket.number).sort()).toEqual(tickets.tickets.map(({ number }) => number).sort());
    for (const one of layout.tickets) for (const other of layout.tickets) if (one !== other && columnKey(one) === columnKey(other)) expect(ranAtOnce(one.ticket, other.ticket), `${one.ticket.number} ${other.ticket.number}`).toBe(false);
  });

  it('keeps the order of every beginning and end', () => {
    const moments = layout.tickets.flatMap(({ ticket: each, y, height }) => [{ atMs: each.endedMs, y }, { atMs: each.beganMs, y: y + height }]).sort((one, other) => other.atMs - one.atMs);
    const wrong = moments.slice(1).filter((moment, at) => (moment.atMs === moments[at]!.atMs ? Math.abs(moment.y - moments[at]!.y) > 0.01 : moment.y <= moments[at]!.y));
    expect(wrong).toEqual([]);
  });

  it('leads no line over a ticket', () => {
    expect(layout.lines.length).toBeGreaterThan(3);
    expect(crossedBy(layout)).toEqual([]);
  });

  it('keeps every line clear of the tickets it passes', () => {
    expect(nearestPassed(layout)).toBeGreaterThanOrEqual(PASSING_PX - 0.01);
  });

  it('draws no line longer than can be seen at once, and tells every other join by a number', () => {
    for (const { top, bottom } of layout.lines) expect(bottom - top).toBeLessThanOrEqual(MOST_LINE_PX);
    const drawn = new Set(layout.lines.map(({ join }) => `${join.later.number} ${join.earlier.number}`));
    const told = (side: 'farOut' | 'farInto') => layout.tickets.flatMap((each) => each[side].map(({ number }) => (side === 'farOut' ? `${each.ticket.number} ${number}` : `${number} ${each.ticket.number}`)));
    const [out, into] = [told('farOut'), told('farInto')];
    const hasTitle = (number: string) => layout.tickets.find((each) => each.ticket.number === number)!.form !== 'slim';
    for (const { later, earlier } of tickets.rewrites) {
      const pair = `${later} ${earlier}`;
      expect([out.includes(pair), into.includes(pair)], pair).toEqual(drawn.has(pair) ? [false, false] : [hasTitle(later), hasTitle(earlier)]);
    }
  });

  it.each([1, 9])('lets the numbers touch no ticket, tab, line or other numbers where a ticket left %i', (tabs) => {
    const rows = rowsOf(layout, given, tabs);
    const meets = (one: Box, other: Box) => one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
    const pieces = layout.lines.flatMap(({ points }) => points.slice(1).map(([x, y], at): Box => ({ left: Math.min(x, points[at]![0]) - 1.25, right: Math.max(x, points[at]![0]) + 1.25, top: Math.min(y, points[at]![1]) - 1.25, bottom: Math.max(y, points[at]![1]) + 1.25 })));
    const around = [...boxesOf(layout), ...pieces];
    for (const row of rows) {
      expect(row.left, `${row.number} ${row.side}`).toBeGreaterThanOrEqual(row.tabsEnd);
      expect(around.filter((box) => meets(row, box)), `${row.number} ${row.side}`).toEqual([]);
      expect(rows.filter((other) => other !== row && meets(row, other))).toEqual([]);
    }
  });

  it('breaks the longer of two lines that cross, and leaves no scrap of it at a ticket', () => {
    const lengths = layout.lines.map(lengthOf);
    expect(lengths).toEqual(lengths.toSorted((one, other) => other - one));
    expect(brokenAt(layout).filter((px) => px - HALF_BREAK_PX < 12)).toEqual([]);
  });

  it('keeps line ends on opposite sides of a ticket apart', () => {
    for (const [number, { left, right }] of endsAt(layout)) for (const one of left) for (const other of right) expect(Math.abs(one - other), number).toBeGreaterThanOrEqual(ENDS_ACROSS_PX);
  });

  it('is the same for the same tickets in another order', () => {
    const turned = { ...tickets, tickets: tickets.tickets.toReversed(), rewrites: tickets.rewrites.toReversed() };
    const plain = ({ tickets: placed, lines }: PictureLayout) => ({ placed: placed.map(({ ticket: { number }, x, y, width, height }) => [number, x, y, width, height]), lines: lines.map(({ path }) => path).sort() });
    expect(plain(layOut([turned], given))).toEqual(plain(layout));
  });
});

it('leads a line straight down to the ticket that stands under it', () => {
  const { lines } = layOut([page([ticket(2, 3, 1), ticket(1, 9, 5)], [[2, 1]])]);
  expect(lines.map(({ arrow }) => arrow.turn)).toEqual([90]);
});

it('tells a join to a ticket that is not there yet by its number, and keeps it once that ticket is there', () => {
  const given = frame();
  const newest = page([ticket(9, 3, 1), ticket(8, 6, 4)], [[9, 2, 40], [9, 8]]);
  const older = page([ticket(2, 12, 9), ticket(1, 20, 15)], [[9, 2, 40], [2, 1]]);
  const layOutPages = createPictureLayouts();
  const above = placeOf(layOutPages([newest], given), 9);
  expect(above.farOut).toEqual([{ number: 'T-2', lines: 40 }]);
  const whole = layOutPages([newest, older], given);
  expect(placeOf(whole, 9)).toEqual(above);
  expect(placeOf(whole, 2).farInto).toEqual([{ number: 'T-9', lines: 40 }]);
  expect(whole.lines.map(({ join }) => `${join.later.number} ${join.earlier.number}`).sort()).toEqual(['T-2 T-1', 'T-9 T-8']);
});

it('lays older tickets beside a page on which every one goes on', () => {
  const open = page(Array.from({ length: 6 }, (_, at) => ticket(at + 10, 2 + at, 0)));
  const layout = layOut([open, page([ticket(2, 5, 1), ticket(1, 9, 6)])], frame());
  expect(layout.tickets).toHaveLength(8);
  for (const one of layout.tickets) for (const other of layout.tickets) if (one !== other && one.x === other.x) expect(ranAtOnce(one.ticket, other.ticket)).toBe(false);
  expect(layOut([page([]), page([ticket(1, 9, 6)])], frame()).tickets).toHaveLength(1);
});

it('keeps the titles of the open ones and of those with a line', () => {
  const many = Array.from({ length: 14 }, (_, at) => ticket(at + 2, 8 + at / 10, at < 2 ? 0 : 1 + at / 10));
  const layout = layOut([page([...many, ticket(1, 30, 20)], [[9, 1]])], frame({ widthPx: 780 }));
  const slim = layout.tickets.filter(({ form }) => form === 'slim').map((each) => each.ticket);
  expect(slim.length).toBeGreaterThan(5);
  expect(slim.some(({ isOpen }) => isOpen)).toBe(false);
  for (const { join } of layout.lines) for (const end of [join.later, join.earlier]) expect(slim).not.toContain(end);
});

it('folds no ticket that left a person something, or that ended last, while another without a line can be', () => {
  const atOnce = Array.from({ length: 12 }, (_, at) => ticket(at + 1, 10 - at / 100, 1 + at / 10, { hasTabs: at === 9 }));
  const layout = layOut([page(atOnce)], frame({ widthPx: 780 }));
  const titled = layout.tickets.filter(({ form }) => form !== 'slim').map((each) => each.ticket.number);
  expect(titled.length).toBeLessThan(atOnce.length);
  expect(titled).toContain('T-10');
  expect(titled).toContain('T-1');
});

describe('older tickets', () => {
  const given = frame({ hasStrip: true, stubPx: 54 });
  const newest = busyPage(300, 3);
  const oldestHours = Math.max(...newest.tickets.map(({ endedMs }) => (newest.topMs - endedMs) / 3_600_000));
  const older = busyPage(300, 9, { oldest: 1000, newestHours: oldestHours });
  const layOutPages = createPictureLayouts();
  const above = layOutPages([newest], given);
  const whole = layOutPages([newest, older], given);

  it('join below and move nothing above them', () => {
    const oldestEnd = Math.max(...above.tickets.map(({ y }) => y));
    for (const before of above.tickets) {
      const after = placeOf(whole, Number(before.ticket.number.slice(2)));
      expect([after.x, after.y, after.width]).toEqual([before.x, before.y, before.width]);
    }
    const joined = whole.tickets.filter((each) => Number(each.ticket.number.slice(2)) >= 1000);
    expect(Math.min(...joined.map(({ y }) => y))).toBeGreaterThan(oldestEnd - 1);
    expect(whole.tickets).toHaveLength(600);
    expect(crossedBy(whole)).toEqual([]);
  });

  it('keep two that ran at once apart too', () => {
    for (const one of whole.tickets) for (const other of whole.tickets) if (one !== other && one.x === other.x) expect(ranAtOnce(one.ticket, other.ticket), `${one.ticket.number} ${other.ticket.number}`).toBe(false);
  });
});

it('asks for the width of a word a bounded number of times, however many tickets there are', () => {
  let asked = 0;
  const measure = (text: string) => {
    asked += 1;
    return text.length * 7;
  };
  layOut([busyPage(300, 3)], frame({ hasStrip: true, stubPx: 54, measure }));
  expect(asked).toBeLessThan(300 * 11 * 10);
});
