import { describe, expect, it } from 'vitest';

import type { RecentChange } from '@/shared/contract/wiki';

import { findInWiki, folderParts, listItems } from './parts';

const folders = (count: number, below = 'src/a') => Array.from({ length: count }, (_, at) => `${below}/f${at}`);
const changed = (path: string): RecentChange => ({
  part: { kind: 'folder', path },
  change: { commit: 'a'.repeat(40), committedAt: '2026-12-28T05:52:00.000Z', title: 'Count the till', lead: '', paragraphs: [], lines: 3, files: [], moreFiles: 0, shapes: [] },
});

const words = { topFolder: 'Top folder', otherFolders: 'Other folders' };

describe('the list of parts', () => {
  it('groups folders by the names they share, and never repeats a group as its only row', () => {
    const parts = folderParts(['web/src', 'web/src/till', 'core/access', 'core/door', 'cmd/shop', '.'], 'en', words);
    expect(parts.map(({ groupName, name }) => [groupName, name])).toEqual([
      ['core', 'access'], ['core', 'door'], ['web/src', 'till'], ['web/src', 'web/src'], ['Other folders', 'cmd/shop'], ['Other folders', 'Top folder'],
    ]);
  });

  it('names every part of a small map', () => {
    expect(listItems(folderParts(folders(60), 'en', words), [], new Set(), null).filter(({ kind }) => kind === 'part')).toHaveLength(60);
  });

  it('shows of a large one the parts that changed last, the opened one, and the press for the rest', () => {
    const parts = folderParts([...folders(70), ...folders(3, 'src/b')], 'en', words);
    const recent = ['f50', 'f40', 'f30', 'f20'].map((name) => changed(`src/a/${name}`));
    const rows = (unfolded: string[]) => listItems(parts, recent, new Set(unfolded), 'src/a/f60').map((item) => (item.kind === 'part' ? item.part.name : `${item.kind} ${item.count}`));
    expect(rows([])).toEqual(['group 70', 'f20', 'f30', 'f40', 'f50', 'f60', 'all 70', 'group 3', 'f0', 'f1', 'f2']);
    expect(rows(['src/a'])).toHaveLength(75);
  });

  it('finds a part by its name in any letters', () => {
    const all = { parts: folderParts(['src/pay/till', 'src/door'], 'en', words), pages: [], sources: [] };
    expect(findInWiki(' TILL ', all)?.parts.map(({ key }) => key)).toEqual(['src/pay/till']);
    expect(findInWiki('  ', all)).toBeNull();
  });
});
