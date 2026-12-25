import { expect, it } from 'vitest';

import { placeMaps } from './place-maps';

const ROOMS = [[1512, 760], [1024, 480], [2400, 1200], [700, 900]] as const;

it.each(ROOMS)('keeps every map in its own cell, in a room of %i x %i', (width, height) => {
  for (let count = 1; count <= 60; count += 1) {
    const { columns, rowHeight, mapSize } = placeMaps(count, width, height);
    expect(columns).toBeGreaterThanOrEqual(1);
    expect(columns).toBeLessThanOrEqual(count);
    expect(mapSize).toBeLessThan(width / columns);
    expect(mapSize).toBeLessThan(rowHeight);
  }
});

it('shows a handful without scrolling, in one row where they fit', () => {
  const few = placeMaps(3, 1512, 760);
  expect(few.columns).toBe(3);
  const twenty = placeMaps(20, 1512, 760);
  expect(Math.ceil(20 / twenty.columns) * twenty.rowHeight).toBeLessThanOrEqual(760);
});

it('is dense from the twenty-first', () => {
  expect(placeMaps(20, 1512, 760).isDense).toBe(false);
  expect(placeMaps(21, 1512, 760).isDense).toBe(true);
});

it('stands before the room is known', () => {
  expect(placeMaps(4, 0, 0)).toMatchObject({ columns: 1 });
});
