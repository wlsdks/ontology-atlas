import { expect, it } from 'vitest';

import { readDue, WATCHED_BEAT_MS } from './read-when-changed';

const last = { atMs: 100_000, stamp: 's1' };
const watched = { stamp: 's1', watchedSinceMs: 90_000, lastChangeAtMs: null };
const after = (ms: number) => last.atMs + ms;

it.each([
  ['nothing told, on its beat', watched, WATCHED_BEAT_MS - 1, null],
  ['nothing told for a minute', watched, WATCHED_BEAT_MS, 'beat'],
  ['a file changed since', { ...watched, lastChangeAtMs: after(1) }, 10_000, 'changed'],
  ['a file changed since, within ten seconds of the read', { ...watched, lastChangeAtMs: after(1) }, 9_999, null],
  ['a file changed before the read', { ...watched, lastChangeAtMs: after(0) }, 10_000, null],
  ['the clock was set back', watched, -86_400_000, 'beat'],
  ['another stamp', { ...watched, stamp: 's2' }, 10_000, 'changed'],
  ['nobody watches', { ...watched, watchedSinceMs: null }, 10_000, 'beat'],
  ['the watch began after the read', { ...watched, watchedSinceMs: after(1) }, 10_000, 'beat'],
  ['no stamp could be taken, so a push would go unseen', { ...watched, stamp: undefined }, 10_000, 'beat'],
] as const)('%s', (_, now, afterMs, due) => {
  expect(readDue(last, now, 10_000, after(afterMs))).toBe(due);
});

it('leaves a beat longer than a minute as it is, and has none for a worktree nobody works in', () => {
  expect(readDue(last, watched, 120_000, after(119_999))).toBeNull();
  expect(readDue(last, watched, null, after(3_600_000))).toBeNull();
});

it('reads a worktree nobody works in once more after the clock was set back, as its next change could look old', () => {
  expect(readDue(last, watched, null, after(-1))).toBe('beat');
});
