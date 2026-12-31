import { expect, it } from 'vitest';

import { nextPutAway, type PutAway, type PutAwayNow } from './put-away-state';

const before: PutAway = { away: ['a'], move: null, wasKnown: true };
const now = (wanted: string[], patch: Partial<PutAwayNow> = {}): PutAwayNow => ({ wanted: new Set(wanted), listed: new Set(['a', 'b', 'c']), held: false, isInFront: true, isKnown: true, isMoving: true, ...patch });

it('moves a task whose time is over, one batch after the other', () => {
  const first = nextPutAway(before, now(['a', 'b']));
  expect(first).toEqual({ away: ['a', 'b'], move: { keys: ['b'], phase: 'leaves' }, wasKnown: true });
  expect(nextPutAway(first, now(['a', 'b', 'c'])), 'the next waits until the line has shut').toBe(first);
  expect(nextPutAway({ ...first, move: null }, now(['a', 'b', 'c'])).move?.keys).toEqual(['c']);
});

it('lets none go away under the hand or behind other windows, and none come back under the hand', () => {
  expect(nextPutAway(before, now(['a', 'b'], { held: true }))).toBe(before);
  expect(nextPutAway(before, now(['a', 'b'], { isInFront: false }))).toBe(before);
  expect(nextPutAway(before, now([], { held: true }))).toBe(before);
  expect(nextPutAway(before, now([], { isInFront: false })).away).toEqual([]);
});

it('places at once what was over before the list knew it, and under reduced motion', () => {
  expect(nextPutAway({ ...before, wasKnown: false }, now(['a', 'b']))).toEqual({ away: ['a', 'b'], move: null, wasKnown: true });
  expect(nextPutAway(before, now(['a', 'b'], { isMoving: false })).move).toBeNull();
});

it('gives up the move of a task that is called back or gone', () => {
  const moving: PutAway = { away: ['a', 'b'], move: { keys: ['b'], phase: 'shown' }, wasKnown: true };
  expect(nextPutAway(moving, now(['a']))).toEqual(before);
  expect(nextPutAway(moving, now(['a', 'b'], { listed: new Set(['a']), held: true }))).toEqual(before);
});
