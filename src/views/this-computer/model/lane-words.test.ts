import { expect, it } from 'vitest';

import { highPlace } from './lane-words';

it.each([
  ['before its line', 280, { left: 184, hidesName: false }],
  ['after the name, where its line stands on it', 40, { left: 138, hidesName: false }],
  ['alone, where the name leaves no room', 200, { left: 104, hidesName: true }],
])('puts the words of a high %s', (_, x, place) => {
  expect(highPlace(x, x === 200 ? 220 : 300, 110, 90)).toEqual(place);
});
