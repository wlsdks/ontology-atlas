import { describe, expect, it } from 'vitest';

import { findInWiki, folderParts, holdersOf, rowsOf, treeOf, type WikiPart } from './parts';

const concept = (key: string, group = ''): WikiPart => ({ key, place: { kind: 'concept', slug: key }, name: key, group, groupName: group, definition: null });
const shown = (parts: readonly WikiPart[], turned: [string, boolean][] = []) =>
  rowsOf(treeOf(parts), new Map(turned), parts.length).map(({ node, depth, isUnfolded }) => `${'  '.repeat(depth)}${node.name}${node.children.length > 0 ? ` ${node.count} ${isUnfolded ? 'open' : 'shut'}` : ''}`);

describe('the list of parts', () => {
  const many = Array.from({ length: 12 }, (_, at) => concept(`p${at}`, 'screens'));

  it('stands whole while it is short, and else folded with the parts of no domain beside the domains', () => {
    expect(shown([concept('till', 'shop'), concept('door', 'shop'), concept('alone')])).toEqual(['shop 2 open', '  till', '  door', 'alone']);
    expect(shown([...many, concept('till', 'shop'), concept('alone')])).toEqual(['screens 12 shut', 'shop 1 shut', 'alone']);
  });

  it('unfolds and folds what was turned, and nothing else', () => {
    expect(shown([...many, concept('till', 'shop')], [['shop', true]])).toEqual(['screens 12 shut', 'shop 1 open', '  till']);
    expect(shown([concept('till', 'shop')], [['shop', false]])).toEqual(['shop 1 shut']);
  });

  it('stands folders under folders, joins those that hold one folder alone, and keeps one that has code of its own', () => {
    const parts = folderParts(['web/src/till', 'web/src', 'core/a/access', 'core/a/door', 'cmd/shop', '.'], 'en', 'Top folder');
    expect(shown(parts)).toEqual(['cmd/shop', 'core/a 2 open', '  access', '  door', 'web/src 1 open', '  till', 'Top folder']);
  });

  it('names every row that holds a part, from the outermost in', () => {
    const tree = treeOf(folderParts(['src/a', 'src/a/b/c', 'src/a/b/d', 'src/e'], 'en', 'Top folder'));
    expect(holdersOf(tree, 'src/a/b/d')).toEqual(['src', 'src/a', 'src/a/b']);
    expect(holdersOf(tree, 'src/gone')).toEqual([]);
  });

  it('finds a part by its name in any letters', () => {
    const all = { parts: folderParts(['src/pay/till', 'src/door'], 'en', 'Top folder'), pages: [], sources: [] };
    expect(findInWiki(' TILL ', all)?.parts.map(({ key }) => key)).toEqual(['src/pay/till']);
    expect(findInWiki('  ', all)).toBeNull();
  });
});
