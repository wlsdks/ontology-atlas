import { expect, it } from 'vitest';

import { parseKeptPlace } from './moru-preferences';

it('reads back a kept place and nothing else', () => {
  const place = { side: 'left', fromSide: 40, end: 'bottom', fromEnd: 84 };
  expect(parseKeptPlace(JSON.stringify(place))).toEqual(place);
  for (const broken of [null, '', 'x', '4', '{}', JSON.stringify({ ...place, fromSide: -1 }), JSON.stringify({ ...place, end: 'middle' }), JSON.stringify({ ...place, fromEnd: '84' })]) {
    expect(parseKeptPlace(broken)).toBeNull();
  }
});
