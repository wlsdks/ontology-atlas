import { expect, it } from 'vitest';

import { slideForPanel } from './clear-of-panel';
import { inView, stretchAt } from './in-view';
import { createPictureLayouts } from './layouts-of-pages';
import { LABELS_APART_PX } from './measures';
import { busyPage, frame, page, ticket } from './picture.fixture';
import { rulerLabels } from './ruler-labels';
import { walkTo } from './walk';

const given = frame({ hasStrip: true, stubPx: 54 });
const busy = createPictureLayouts()([busyPage(300, 3)], given);

it('keeps in view what the window meets, and the ticket with the focus wherever it stands', () => {
  const last = busy.tickets.at(-1)!.ticket.number;
  const shown = inView(busy, stretchAt(0, 800), [last]);
  expect(shown.tickets.length).toBeLessThan(150);
  expect(shown.tickets.map((each) => each.ticket.number)).toContain(last);
  expect(inView(busy, stretchAt(0, 800), [null]).tickets.map((each) => each.ticket.number)).not.toContain(last);
});

it('sets no two labels of the ruler closer than they can be read, for parts of the day and for hours', () => {
  for (const [layout, byHour] of [[busy, true], [createPictureLayouts()([busyPage(33, 7, { perHour: 1 })], frame()), false]] as const) {
    const labels = rulerLabels({ tickets: layout.tickets.map((each) => each.ticket), clock: layout.clock, topMs: layout.topMs, nowPx: layout.nowPx, byHour });
    expect(labels.some(({ kind }) => kind === 'day')).toBe(true);
    expect(labels.some(({ kind }) => kind === (byHour ? 'hour' : 'part'))).toBe(true);
    expect(labels.slice(1).filter(({ y }, at) => y - labels[at]!.y < LABELS_APART_PX)).toEqual([]);
  }
});

it('walks by the arrow keys within a column and to the next one, and to both ends', () => {
  const layout = createPictureLayouts()([page([ticket(4, 2, 0), ticket(3, 5, 1), ticket(2, 9, 6), ticket(1, 20, 12)], [[2, 1]])], frame());
  const columnOf = (number: string) => layout.tickets.find((each) => each.ticket.number === number)!.column;
  expect(walkTo(layout, 'T-4', 'End')).toBe('T-1');
  expect(walkTo(layout, 'T-1', 'Home')).toBe('T-4');
  expect(walkTo(layout, 'T-4', 'ArrowUp')).toBeNull();
  const over = ['T-4', 'T-3'].find((number) => columnOf(number) === columnOf('T-2'))!;
  expect(walkTo(layout, over, 'ArrowDown')).toBe('T-2');
  expect(walkTo(layout, 'T-2', 'ArrowUp')).toBe(over);
  const beside = walkTo(layout, 'T-4', columnOf('T-3') > columnOf('T-4') ? 'ArrowRight' : 'ArrowLeft');
  expect(beside).toBe('T-3');
  expect(walkTo(layout, 'T-4', 'a')).toBeUndefined();
});

it('slides the picture only as far as the pressed ticket needs to stand clear of the panel', () => {
  const rightmost = busy.tickets.filter(({ form }) => form !== 'slim').toSorted((one, other) => other.x - one.x)[0]!;
  const leftmost = busy.tickets.toSorted((one, other) => one.x - other.x)[0]!;
  const view = { widthPx: given.widthPx, scrolledPx: 0, hasStrip: true };
  expect(slideForPanel(busy, view, leftmost.ticket.number, new Set())).toBe(0);
  const slide = slideForPanel(busy, view, rightmost.ticket.number, new Set());
  expect(slide).toBeGreaterThan(0);
  expect(rightmost.x + rightmost.width - slide).toBeLessThan(given.widthPx - 388);
});
