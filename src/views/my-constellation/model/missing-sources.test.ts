import { expect, it } from 'vitest';

import { missingLinesOf } from './missing-sources';

it('says nothing where nothing is missing', () => {
  expect(missingLinesOf({ commitGaps: [], sessionGaps: [] }, true)).toEqual([]);
});

it('says why each source is short once, with the door to Improve only where its switch would help', () => {
  expect(missingLinesOf({ commitGaps: ['history-cut', 'no-person'], sessionGaps: ['never-checked', 'checks-off'] }, true)).toEqual([
    { words: 'commits.no-person', door: 'git' },
    { words: 'sessions.never-on', door: 'improve' },
  ]);
  expect(missingLinesOf({ commitGaps: ['too-slow'], sessionGaps: ['checks-off'] }, true)).toEqual([
    { words: 'commits.too-slow', door: 'retry' },
    { words: 'sessions.checks-off', door: 'improve' },
  ]);
  expect(missingLinesOf({ commitGaps: [], sessionGaps: ['unsupported'] }, true)).toEqual([{ words: 'sessions.unsupported', door: null }]);
});

it('says a folder neither source reaches once', () => {
  expect(missingLinesOf({ commitGaps: ['code-unreached'], sessionGaps: ['code-unreached'] }, true)).toEqual([{ words: 'commits.code-unreached', door: null }]);
});

it('leaves the name to a terminal where the code is another repository than the one Git shows', () => {
  expect(missingLinesOf({ commitGaps: ['no-person'], sessionGaps: [] }, false)).toEqual([{ words: 'commits.no-person-elsewhere', door: null }]);
});
