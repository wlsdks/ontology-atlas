import { expect, it } from 'vitest';

import { wallShapeOf } from './wall-shape';

it.each([
  [43, { 3: [15, 2], 6: [8, 1], 9: [5, 2], 11: [4, 1] }],
  [44, { 3: [15, 1], 6: [8, 1], 9: [5, 1], 11: [5, 1] }],
  [5, { 3: [2, 1], 6: [1, 1], 9: [1, 1], 11: [1, 1] }],
  [1, { 3: [1, 2], 6: [1, 1], 9: [1, 1], 11: [1, 1] }],
  [0, { 3: [1, 1], 6: [1, 1], 9: [1, 1], 11: [1, 1] }],
])('gives %i agents and the last tile their rows and its span', (agents, expected) => {
  const { byColumns } = wallShapeOf(agents);
  expect(Object.fromEntries(Object.entries(byColumns).map(([columns, { rows, lastSpan }]) => [columns, [rows, lastSpan]]))).toEqual(expected);
});

it('stands fewer than a row of six side by side', () => {
  expect([0, 1, 5, 6, 43].map((agents) => wallShapeOf(agents).isFew)).toEqual([true, true, true, false, false]);
});
