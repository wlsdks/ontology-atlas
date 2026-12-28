import { expect, it } from 'vitest';

import { missingLinesOf } from './missing-sources';

it('says nothing where nothing is missing', () => {
  expect(missingLinesOf({ commitGaps: [], sessionGaps: [] })).toEqual([]);
});

it('says why each source is short once, with the door to Improve only where its switch would help', () => {
  expect(missingLinesOf({ commitGaps: ['history-cut', 'no-person'], sessionGaps: ['never-checked', 'checks-off'] })).toEqual([
    { words: 'commits.no-person', door: null },
    { words: 'sessions.never-on', door: 'improve' },
  ]);
  expect(missingLinesOf({ commitGaps: ['too-slow'], sessionGaps: ['checks-off'] })).toEqual([
    { words: 'commits.too-slow', door: 'retry' },
    { words: 'sessions.checks-off', door: 'improve' },
  ]);
  expect(missingLinesOf({ commitGaps: [], sessionGaps: ['unsupported'] })).toEqual([{ words: 'sessions.unsupported', door: null }]);
});

it('says a folder neither source reaches once', () => {
  expect(missingLinesOf({ commitGaps: ['code-unreached'], sessionGaps: ['code-unreached'] })).toEqual([{ words: 'commits.code-unreached', door: null }]);
});
