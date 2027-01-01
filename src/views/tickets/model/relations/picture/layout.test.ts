import { describe, expect, it } from 'vitest';

import type { PictureLayout, PlacedTicket } from './layout';
import { createPictureLayouts } from './layouts-of-pages';
import { ENDS_ACROSS_PX, TABS_PX } from './measures';
import { ranAtOnce } from './picture-ticket';
import { busyPage, frame, page, ticket } from './picture.fixture';

const layOut = (...[pages, given = frame()]: Parameters<ReturnType<typeof createPictureLayouts>> | [Parameters<ReturnType<typeof createPictureLayouts>>[0]]) => createPictureLayouts()(pages, given);
const placeOf = (layout: PictureLayout, number: number) => layout.tickets.find((each) => each.ticket.number === `T-${number}`)!;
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

it('draws no line to a ticket without the room for its title, and keeps the titles of the open ones', () => {
  const many = Array.from({ length: 14 }, (_, at) => ticket(at + 2, 8 + at / 10, at < 2 ? 0 : 1 + at / 10));
  const layout = layOut([page([...many, ticket(1, 30, 20)], [[9, 1]])], frame({ widthPx: 780 }));
  const slim = layout.tickets.filter(({ form }) => form === 'slim').map((each) => each.ticket);
  expect(slim.length).toBeGreaterThan(5);
  expect(slim.some(({ isOpen }) => isOpen)).toBe(false);
  for (const { join } of layout.lines) for (const end of [join.later, join.earlier]) expect(slim).not.toContain(end);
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
