import { expect, it } from 'vitest';

import { createStrayKey, SECOND_TAP_MS } from './stray-key';

const [PRESS, HELD] = [{ repeat: false }, { repeat: true }];

it('takes the key still held and a second tap for as long as it is held, and no later press', () => {
  let now = 0;
  const stray = createStrayKey(() => now);
  expect(stray.takes(PRESS), 'the keyboard has not moved').toBe(false);
  stray.keyboardMoves();
  now = SECOND_TAP_MS * 4;
  expect(stray.takes(HELD), 'held since before').toBe(true);
  stray.keyboardMoves();
  now += SECOND_TAP_MS - 1;
  expect(stray.takes(PRESS)).toBe(true);
  now += SECOND_TAP_MS;
  expect(stray.takes(HELD), 'the second tap, held').toBe(true);
  expect([stray.takes(PRESS), stray.takes(HELD)]).toEqual([false, false]);
});
