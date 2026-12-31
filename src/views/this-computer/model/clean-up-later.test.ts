import { expect, it } from 'vitest';

import { laterRowsOf } from './clean-up-later';
import type { CleanUpRow, StayWord } from './clean-up-rows';

const GB = 1_000_000_000;
const kept = (name: string, word: StayWord, heldGb: number, cacheGb = 0, isMerged = false): CleanUpRow => ({
  id: name, planKey: null, name, path: name, bytes: heldGb * GB, parts: { cacheBytes: 0, stayingCacheBytes: cacheGb * GB, nodeModulesBytes: 0, restBytes: 0 },
  line: { kind: 'word', word, reason: null }, server: null, branch: null, lastCommitAtMs: null, isMerged,
});

it('names only what a condition that ends will give, and of one in use its build cache alone', () => {
  const later = laterRowsOf([kept('built', 'justUsed', 30, 9), kept('branch', 'notSeenInBase', 12), kept('unjudged', 'untold', 30, 3), kept('changed', 'uncommitted', 50), kept('open', 'agent', 40), kept('merged', 'agent', 20, 0, true)]);
  expect(later.map(({ row, when, bytes }) => [row.name, when, bytes])).toEqual([['merged', 'agent', 20 * GB], ['branch', 'base', 12 * GB], ['built', 'justUsed', 9 * GB], ['unjudged', 'untold', 3 * GB]]);
});

it('leaves out what would give less than 1 GB', () => {
  expect(laterRowsOf([kept('branch', 'notSeenInBase', 0.9), kept('built', 'justUsed', 30, 0.9), kept('open', 'inUse', 30)])).toEqual([]);
});
