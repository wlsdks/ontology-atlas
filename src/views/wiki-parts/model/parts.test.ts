import { describe, expect, it } from 'vitest';

import type { RecentChange } from '@/shared/contract/wiki';

import { findInWiki, folderParts, listItems } from './parts';

const folders = (count: number, below = 'src/a') => Array.from({ length: count }, (_, at) => `${below}/f${at}`);
const changed = (path: string, title = 'Count the till', said = 'The till never added up.'): RecentChange => ({
  part: { kind: 'folder', path },
  change: { commit: 'a'.repeat(40), committedAt: '2026-12-28T05:52:00.000Z', title, lead: said, paragraphs: [said], lines: 3, files: [], moreFiles: 0, shapes: [] },
});

describe('the list of parts', () => {
  it('names a folder by what follows the first two names of its path', () => {
    const parts = folderParts(['src/pay/till', 'src/pay', '.'], 'en', 'Top folder');
    expect(parts.map(({ groupName, name }) => [groupName, name])).toEqual([['src/pay', 'src/pay'], ['src/pay', 'till'], ['Top folder', 'Top folder']]);
  });

  it('names every part of a small map', () => {
    expect(listItems(folderParts(folders(60), 'en', ''), [], new Set(), null).filter(({ kind }) => kind === 'part')).toHaveLength(60);
  });

  it('shows of a large one the parts that changed last, the opened one, and the press for the rest', () => {
    const parts = folderParts([...folders(70), ...folders(3, 'src/b')], 'en', '');
    const recent = ['f50', 'f40', 'f30', 'f20'].map((name) => changed(`src/a/${name}`));
    const rows = (unfolded: string[]) => listItems(parts, recent, new Set(unfolded), 'src/a/f60').map((item) => (item.kind === 'part' ? item.part.name : `${item.kind} ${item.count}`));
    expect(rows([])).toEqual(['group 70', 'f20', 'f30', 'f40', 'f50', 'f60', 'all 70', 'group 3', 'f0', 'f1', 'f2']);
    expect(rows(['src/a'])).toHaveLength(75);
  });

  it('finds a reason by a word of it', () => {
    const all = { parts: [], reasons: [changed('src/a'), changed('src/b', 'Open the door', 'It stuck.')], pages: [], sources: [] };
    expect(findInWiki(' STUCK ', all)?.reasons.map(({ change }) => change.title)).toEqual(['Open the door']);
    expect(findInWiki('  ', all)).toBeNull();
  });
});
