import { expect, it } from 'vitest';

import { isPutAway, newestEndFirst, PUT_AWAY_AFTER_MS, type TaskRest, withSights } from './put-away';

const MINUTE = 60_000;
const NOW = 1_798_000_000_000;
const rest = (endedAgo: number | null, patch: Partial<TaskRest> = {}): TaskRest => ({ failed: false, endedAtMs: endedAgo === null ? null : NOW - endedAgo * MINUTE, isUnread: false, wentWrong: false, ...patch });
const isAway = (one: TaskRest, seenAgo: number | null = null, after: keyof typeof PUT_AWAY_AFTER_MS = '1h') =>
  isPutAway(one, { afterMs: PUT_AWAY_AFTER_MS[after], sight: seenAgo === null ? undefined : { endedAtMs: one.endedAtMs, atMs: NOW - seenAgo * MINUTE }, nowMs: NOW });

it('puts a read end away once the chosen time went by, and never under Never', () => {
  expect([59, 60].map((ago) => isAway(rest(ago)))).toEqual([false, true]);
  expect((['30m', '1h', '3h', '1d', 'never'] as const).map((after) => isAway(rest(170), null, after))).toEqual([true, true, false, false, false]);
});

it('counts an end nobody looked at from when the list first showed it, and not from the end', () => {
  const unread = rest(600, { isUnread: true });
  expect([null, 59, 60].map((seen) => isAway(unread, seen))).toEqual([false, false, true]);
  expect(isAway(rest(null)), 'nor one at a time nobody knows').toBe(false);
  expect(isAway(rest(null), 60)).toBe(true);
});

it('leaves what failed or was cut off where it stands', () => {
  expect(isAway(rest(600, { wentWrong: true }), 600)).toBe(false);
});

it('keeps the first sight of an end, and starts anew with a later one', () => {
  const rests = (endedAgo: number) => new Map([['a', rest(endedAgo, { isUnread: true })], ['b', rest(5)]]);
  const first = withSights(new Map(), rests(50), NOW);
  expect([...first.keys()], 'a read end needs none').toEqual(['a']);
  expect(withSights(first, rests(50), NOW + MINUTE)).toBe(first);
  expect(withSights(first, rests(10), NOW + MINUTE).get('a')?.atMs).toBe(NOW + MINUTE);
});

it('puts the newest end first, and one without a time last', () => {
  expect([rest(null), rest(30), rest(5)].sort(newestEndFirst)).toEqual([rest(5), rest(30), rest(null)]);
});
