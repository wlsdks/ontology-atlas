import { describe, expect, it } from 'vitest';

import { PAIR_COLUMNS, PUSH_TIMES_COLUMNS } from './checks-columns';

const firstTrack = (columns: string) => /grid-cols-\[([^_\]]+)/.exec(columns)?.[1];

describe('Push stage columns', () => {
  it('starts Push times\' last-push column where the command rows\' second column starts', () => {
    expect(firstTrack(PAIR_COLUMNS)).toBe('minmax(0,13.5rem)');
    expect(firstTrack(PUSH_TIMES_COLUMNS)).toBe(firstTrack(PAIR_COLUMNS));
    expect(PUSH_TIMES_COLUMNS).toContain('gap-x-3');
    expect(PAIR_COLUMNS).toContain('gap-x-3');
  });
});
