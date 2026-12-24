import { expect, it } from 'vitest';

import { createWatchTrust, DOUBT_MS } from './watch-trust';

const watched = { stamp: 's1', watchedSinceMs: 0, lastChangeAtMs: null as number | null };
const found = (files: string, atMs: number, stamp: string | null = 's1') => ({ files, atMs, stamp });
const JUDGED_AT_MS = 80_000;
let visits = 0;

/** A read at 1 s, another at a minute that finds other files, and what is believed once a notice is overdue. */

function believed(second: ReturnType<typeof found>, now = watched, watchedSinceMs: number | null = 0) {
  const trust = createWatchTrust(`/repo-${(visits += 1)}`);
  trust.found('w', found('a', 1_000), watchedSinceMs);
  trust.found('w', second, watchedSinceMs);
  expect(trust.weigh('w', now, 62_000), 'a notice may still be on its way').toBe(now);
  return trust.weigh('w', now, JUDGED_AT_MS).watchedSinceMs;
}

it('doubts a watch that told nothing of a change a read found, for ten minutes', () => {
  expect(believed(found('b', 60_000))).toBeNull();
  const trust = createWatchTrust('/loses');
  trust.found('w', found('a', 1_000), 0);
  trust.found('w', found('b', 60_000), 0);
  trust.weigh('w', watched, JUDGED_AT_MS);
  expect(trust.weigh('other', watched, JUDGED_AT_MS + 1).watchedSinceMs, 'one watcher serves all').toBeNull();
  expect(createWatchTrust('/loses').weigh('w', watched, JUDGED_AT_MS + DOUBT_MS - 1).watchedSinceMs, 'the next visit').toBeNull();
  expect(createWatchTrust('/another').weigh('w', watched, JUDGED_AT_MS + 1)).toBe(watched);
  expect(trust.weigh('w', watched, JUDGED_AT_MS + DOUBT_MS)).toBe(watched);
});

it('ends its doubt when the clock was set back, and not as much later', () => {
  const trust = createWatchTrust('/clock');
  trust.found('w', found('a', 1_000), 0);
  trust.found('w', found('b', 60_000), 0);
  expect(trust.weigh('w', watched, JUDGED_AT_MS).watchedSinceMs).toBeNull();
  expect(trust.weigh('w', watched, JUDGED_AT_MS - 1)).toBe(watched);
});

it.each([
  ['the files are the same', found('a', 60_000), watched, 0],
  ['the change was told, however late', found('b', 60_000), { ...watched, lastChangeAtMs: 59_000 }, 0],
  ['a commit or a staged file moved the stamp', found('b', 60_000, 's2'), watched, 0],
  ['a commit was seen only after the read', found('b', 60_000), { ...watched, stamp: 's2' }, 0],
  ['another watch has begun since', found('b', 60_000), { ...watched, watchedSinceMs: 61_000 }, 0],
  ['the watch began after the read before', found('b', 60_000), { ...watched, watchedSinceMs: 5_000 }, 5_000],
] as const)('believes it when %s', (_, second, now, since) => {
  expect(believed(second, now, since)).toBe(now.watchedSinceMs);
});
