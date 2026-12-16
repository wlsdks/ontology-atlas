import { describe, expect, it } from 'vitest';

import { PAIR_GRID, PUSH_TIMES_TAIL, SUBGRID } from './checks-columns';

const tracks = (columns: string) => /grid-cols-\[([^\]]+)\]/.exec(columns)?.[1].split('_') ?? [];

describe('Push stage columns', () => {
  it('sizes the name track to the widest name up to a cap, so a command starts right after it', () => {
    expect(tracks(PAIR_GRID)[0]).toMatch(/^fit-content\(/);
  });

  it("starts Push times' last-push column on the command track, as a subgrid row of the stage", () => {
    expect(SUBGRID).toContain('grid-cols-subgrid');
    // The tail spans the command and CI tracks, so its first column starts where commands start.
    expect(PUSH_TIMES_TAIL).toContain('col-span-2');
    expect(tracks(PAIR_GRID)).toHaveLength(3);
  });
});
