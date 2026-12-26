import { expect, it } from 'vitest';

import { createStrayKey, SECOND_TAP_MS } from './stray-key';

const press = (key: string, more: Partial<KeyboardEvent> = {}) => ({ key, repeat: false, ...more }) as KeyboardEvent;
const held = (key: string) => press(key, { repeat: true });

it('takes a key still held and a second tap for as long as it is held, and no later press', () => {
  let now = 0;
  const stray = createStrayKey(() => now);
  expect([stray.takes(press('Enter')), stray.takes(held('Enter'))], 'the keyboard has not moved').toEqual([false, false]);
  stray.keyboardMoves();
  now += SECOND_TAP_MS * 4;
  expect(stray.takes(held('Enter')), 'held since before').toBe(true);
  stray.keyboardMoves();
  now += SECOND_TAP_MS - 1;
  expect([stray.takes(press('Enter')), stray.takes(press('Escape'))]).toEqual([true, true]);
  expect(stray.takes(press('Enter', { isComposing: true })), 'it ends a syllable').toBe(false);
  now += SECOND_TAP_MS;
  expect(stray.takes(held('Enter')), 'the second tap, held').toBe(true);
  expect([stray.takes(press('Enter')), stray.takes(held('Enter'))]).toEqual([false, false]);
});

it('takes a held digit and no letter that is typed, also with another key pressed between', () => {
  const stray = createStrayKey(() => 0);
  stray.keyboardMoves();
  expect(stray.takes(held('1'))).toBe(true);
  expect([stray.takes(press('a')), stray.takes(held('a')), stray.takes(held('1'))]).toEqual([false, false, true]);
  expect([stray.takes(press('1')), stray.takes(held('1'))]).toEqual([false, false]);
});

it('takes only a held key where the person went on purpose', () => {
  const stray = createStrayKey(() => 0);
  stray.keyboardMoves({ isOnPurpose: true });
  expect([stray.takes(held('Enter')), stray.takes(press('Enter')), stray.takes(held('Enter'))]).toEqual([true, false, false]);
});
