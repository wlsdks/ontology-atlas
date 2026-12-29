import { describe, expect, it } from 'vitest';

import type { RecentChange } from '@/shared/contract/wiki';

import { findInWiki, folderParts, listItems, newestFirst } from './parts';

const folders = (count: number, below = 'src/a') => Array.from({ length: count }, (_, at) => `${below}/f${at}`);
const changed = (path: string): RecentChange => ({
  part: { kind: 'folder', path },
  change: { commit: 'a'.repeat(40), committedAt: '2026-12-28T05:52:00.000Z', title: 'Count the till', lead: '', paragraphs: [], lines: 3, files: [], moreFiles: 0 },
});

const words = { topFolder: 'Top folder', otherFolders: 'Other folders' };

describe('the list of parts', () => {
  it('groups folders by the names they share, and never repeats a group as its only row', () => {
    const parts = folderParts(['web/src', 'web/src/till', 'core/access', 'core/door', 'cmd/shop', '.'], 'en', words);
    expect(parts.map(({ groupName, name }) => [groupName, name])).toEqual([
      ['core', 'access'], ['core', 'door'], ['web/src', 'till'], ['web/src', 'web/src'], ['Other folders', 'cmd/shop'], ['Other folders', 'Top folder'],
    ]);
  });

  const rowsOf = (count: number, changedLast: string[], { unfolded = [] as string[], opened = null as string | null } = {}) =>
    listItems(folderParts([...folders(count), 'src/b/x', 'src/b/y'], 'en', words), newestFirst(changedLast.map((name) => changed(`src/a/${name}`))), new Set(unfolded), opened)
      .map((item) => (item.kind === 'part' ? `${item.isAfterDays ? '| ' : ''}${item.part.name}` : `${item.kind} ${item.count}`));

  it('shows of a large group the three parts that changed last, the opened one below them, and the press for the rest', () => {
    expect(rowsOf(9, ['f5', 'f8', 'f4', 'f3'], { opened: 'src/a/f1' })).toEqual(['group 9', 'f5', 'f8', 'f4', 'f1', 'all 9', 'group 2', 'x', 'y']);
    expect(rowsOf(9, ['f5'])).toEqual(['group 9', 'f5', 'f0', 'f1', 'all 9', 'group 2', 'x', 'y']);
  });

  it('keeps the rows above in place when a group unfolds, and sets those without a day apart', () => {
    expect(rowsOf(7, ['f5', 'f6', 'f4', 'f3'], { unfolded: ['src/a'] })).toEqual(['group 7', 'f5', 'f6', 'f4', 'f3', '| f0', 'f1', 'f2', 'group 2', 'x', 'y']);
  });

  it('shows a group of six whole', () => {
    expect(rowsOf(6, [])).toEqual(['group 6', 'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'group 2', 'x', 'y']);
  });

  it('finds a part by its name in any letters', () => {
    const all = { parts: folderParts(['src/pay/till', 'src/door'], 'en', words), pages: [], sources: [] };
    expect(findInWiki(' TILL ', all)?.parts.map(({ key }) => key)).toEqual(['src/pay/till']);
    expect(findInWiki('  ', all)).toBeNull();
  });
});
