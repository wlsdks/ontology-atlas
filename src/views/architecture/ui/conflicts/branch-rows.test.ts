import { describe, expect, it } from 'vitest';

import type { ConflictPair, ConflictSide, UntriedPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';

import { besidePartners, branchHues, branchRows, foldedRows, isBranch, type Hue, type ReadAnswer } from './branch-rows';

const side = (branch: string): ConflictSide => ({ branch, path: `/w/${branch}`, head: '1', committedAtMs: 0, agent: null, inProgress: false, uncommittedFiles: 0 });
const pair = (a: string, b: string, patch: Partial<ConflictPair> = {}): ConflictPair => ({ id: `${a}|${b}`, a: side(a), b: side(b), bIsBase: b === 'main', quiet: [], files: [], ...patch });
const untried = (a: string, b: string, branch: string | null = null): UntriedPair => ({ id: `${a}|${b}`, a, b, files: [], reason: branch ? 'uncommitted' : 'failed', branch });
const read = (compared: string[], patch: Partial<ReadAnswer> = {}): ReadAnswer => ({
  state: 'read', readAtMs: 0, base: 'main', branches: compared.length, pairs: [], clean: [], untried: [],
  compared: compared.map((branch) => ({ branch, path: null, agent: null, ahead: 1 })), ...patch,
});
const standings = (answer: ReadAnswer) => branchRows(answer).map(({ branch, standing }) => `${branch} ${standing}`);

describe('branchRows', () => {
  it('stands conflicts first, then one with the base, then what nobody compared, then the clean', () => {
    const answer = read(['clean', 'a', 'b', 'late', 'old', 'older'], {
      pairs: [pair('old', 'older', { quiet: ['old'] }), pair('late', 'main'), pair('a', 'b')],
      untried: [untried('dirty', 'main', 'dirty')],
    });
    expect(standings(answer)).toEqual(['a clash', 'b clash', 'old clash', 'older clash', 'late baseClash', 'dirty untried', 'clean arrives']);
  });

  it('lets a branch arrive only once every one of its pairs was compared', () => {
    const answer = read(['a', 'b', 'c'], { untried: [untried('a', 'b')] });
    expect(standings(answer)).toEqual(['a untried', 'b untried', 'c arrives']);
  });

  it('walks a chain from its end, whatever the order its pairs come in', () => {
    expect(besidePartners([['b', 'c'], ['a', 'b'], ['c', 'd']])).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('foldedRows', () => {
  const rows = branchRows(read(Array.from({ length: 11 }, (_, index) => `b${index}`)));

  it('keeps four of a long clean run and one row that opens the rest', () => {
    const folded = foldedRows(rows, new Set());
    expect(folded).toHaveLength(5);
    expect(folded.at(-1)).toMatchObject({ hidden: 7, isOpen: false });
    expect(foldedRows(rows, new Set(['arrives'])).filter(isBranch)).toHaveLength(11);
    expect(foldedRows(rows.slice(0, 5), new Set())).toHaveLength(5);
  });
});

describe('branchHues', () => {
  it('gives neighbours different hues and keeps each branch’s own through the next comparison', () => {
    const first = branchHues(['a', 'b', 'c', 'd', 'e', 'f'], new Map());
    expect([...first.values()]).toEqual([1, 2, 3, 4, 5, 1]);
    const next = branchHues(['c', 'new', 'a'], first);
    expect([next.get('c'), next.get('a')]).toEqual([3, 1] satisfies Hue[]);
    expect([1, 3]).not.toContain(next.get('new'));
  });
});
