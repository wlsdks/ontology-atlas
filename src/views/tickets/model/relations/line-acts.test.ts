import { expect, it } from 'vitest';

import { actsOn } from './line-acts';

it('offers what is missing on the map, and without a map the code alone', () => {
  const folder = { to: { kind: 'folder', folder: 'src/mail' } } as const;
  const concept = { to: { kind: 'concept', concept: 'capabilities/cart' } } as const;
  expect(actsOn(folder, true)).toEqual(['putOnMap', 'takeApart']);
  expect(actsOn(concept, true)).toEqual(['link', 'takeApart']);
  expect(actsOn(folder, false)).toEqual(['takeApart']);
  expect(actsOn(concept, false)).toEqual(['takeApart']);
});
