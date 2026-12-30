import { expect, it } from 'vitest';

import { glanceSizesOf } from './glance-sizes';

it.each([
  ['1440 beside the agent panel', 492, { isBarsOnly: true, timeWidth: 0, track: 286 }],
  ['1040', 604, { isBarsOnly: true, timeWidth: 0, track: 398 }],
  ['the last without a chart', 741, { isBarsOnly: true, timeWidth: 0 }],
  ['the first with one', 742, { isBarsOnly: false, isFolded: true, timeWidth: 300, track: 162 }],
  ['the first that is not folded', 860, { isBarsOnly: false, isFolded: false, timeWidth: 268, track: 336 }],
])('a list at %s', (_, width, sizes) => {
  expect(glanceSizesOf(width)).toMatchObject(sizes);
});

it('draws neither a chart nor what stands for it before the list is measured', () => {
  expect(glanceSizesOf(0)).toMatchObject({ isBarsOnly: false, timeWidth: 0 });
});
