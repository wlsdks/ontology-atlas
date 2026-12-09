import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { arrivalFigure, figureCounts, figureGroups, listBlocks } from './unknown-figures';

const row = (slug: string, line: number | null, state: RecordedUnknown['state'], statement = `${slug} ${line}`): RecordedUnknown =>
  ({ slug, line, state, statement, paths: [] });

const ROWS = [
  row('capabilities/a', null, 'raised'),
  row('capabilities/a', 10, 'unread'),
  row('capabilities/a', 11, 'question'),
  row('capabilities/b', 4, 'needsRun'),
  row('capabilities/b', 5, 'unread'),
  row('domains/c', 7, 'unread'),
];

describe('figureCounts', () => {
  it('counts a question and a reserved document both as for you', () => {
    expect(figureCounts(ROWS)).toEqual({ unread: 3, needsRun: 1, forYou: 2 });
  });
});

describe('figureGroups', () => {
  it('groups a figure by concept, keeping the reader order of concepts and rows', () => {
    expect(figureGroups(ROWS, 'unread').map((group) => [group.slug, group.rows.map((r) => r.line)])).toEqual([
      ['capabilities/a', [10]],
      ['capabilities/b', [5]],
      ['domains/c', [7]],
    ]);
    expect(figureGroups(ROWS, 'forYou').map((group) => [group.slug, group.rows.map((r) => r.state)])).toEqual([
      ['capabilities/a', ['raised', 'question']],
    ]);
  });
});

describe('arrivalFigure', () => {
  it('opens on For you when a person has a row, otherwise on Not read yet', () => {
    expect(arrivalFigure(ROWS)).toBe('forYou');
    expect(arrivalFigure(ROWS.filter((r) => r.state !== 'question' && r.state !== 'raised'))).toBe('unread');
    expect(arrivalFigure([])).toBe('unread');
  });
});

describe('listBlocks', () => {
  it('lists For you, then Needs a run, then Not read yet, a concept per block, each section opening with its totals', () => {
    expect(listBlocks(ROWS).map((block) => [block.figure, block.slug, block.rows.length, block.section])).toEqual([
      ['forYou', 'capabilities/a', 2, { rows: 2, concepts: 1 }],
      ['needsRun', 'capabilities/b', 1, { rows: 1, concepts: 1 }],
      ['unread', 'capabilities/a', 1, { rows: 3, concepts: 3 }],
      ['unread', 'capabilities/b', 1, null],
      ['unread', 'domains/c', 1, null],
    ]);
  });
});
