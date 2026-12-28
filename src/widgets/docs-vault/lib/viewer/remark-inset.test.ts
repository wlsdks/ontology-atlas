import { describe, expect, it } from 'vitest';

import type { MarkdownNode } from '@/shared/lib/library/citation-tree';
import { remarkInset, type InsetPlace } from './remark-inset';

const heading = (depth: number): MarkdownNode => ({ type: 'heading', depth, children: [] });
const block = (type: string): MarkdownNode => ({ type, children: [] });

/** The blocks around the seat, as `h1 p | h2 list`. */
function seated(place: InsetPlace, children: MarkdownNode[]): string {
  const tree: MarkdownNode = { type: 'root', children };
  remarkInset(place)(tree);
  return tree.children!.map(({ type, depth }) => (type === 'inset' ? '|' : type === 'heading' ? `h${depth}` : type)).join(' ');
}

describe('the seat a page gives its own block in a document', () => {
  it('is under the title, or under the first paragraph', () => {
    const text = () => [heading(1), block('paragraph'), block('paragraph'), heading(2), block('list')];
    expect(seated('title', text())).toBe('h1 | paragraph paragraph h2 list');
    expect(seated('lead', text())).toBe('h1 paragraph | paragraph h2 list');
  });

  it('stands in every text, whatever it starts with', () => {
    expect(seated('lead', [])).toBe('|');
    expect(seated('title', [block('paragraph'), heading(1)])).toBe('paragraph h1 |');
    expect(seated('lead', [block('paragraph'), heading(2)])).toBe('paragraph | h2');
    expect(seated('lead', [heading(1), heading(2), block('paragraph')]), 'a section owns its own paragraph').toBe('h1 | h2 paragraph');
    expect(seated('lead', [heading(1), block('blockquote'), block('paragraph')])).toBe('h1 blockquote paragraph |');
  });
});
