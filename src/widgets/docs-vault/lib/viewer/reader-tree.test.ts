import { describe, expect, it } from 'vitest';
import { rewriteWikilinks } from '@/shared/lib/library/source-citation';
import type { MarkdownNode } from '@/shared/lib/library/citation-tree';
import { readerTree } from './reader-tree';

function wikilink(target: string): MarkdownNode {
  const url = /\(([^)]*)\)/.exec(rewriteWikilinks(`[[${target}]]`))![1]!;
  return { type: 'link', url, children: [{ type: 'text', value: target }] };
}

const text = (value: string): MarkdownNode => ({ type: 'text', value });
const paragraph = (...children: MarkdownNode[]): MarkdownNode => ({ type: 'paragraph', children });

function run(root: MarkdownNode) {
  let counts: ReadonlyMap<string, number> = new Map();
  readerTree((next) => { counts = next; })(root);
  return counts;
}

describe('readerTree', () => {
  it('puts a dot between page links that only whitespace separates', () => {
    const para = paragraph(wikilink('a'), text(' '), wikilink('b'), text(' and '), wikilink('c'));
    run({ type: 'root', children: [para] });
    expect(para.children![1]).toMatchObject({ type: 'text', value: ' · ' });
    expect(para.children![3]).toMatchObject({ value: ' and ' });
  });

  it('leaves whitespace beside a citation alone', () => {
    const para = paragraph(wikilink('a'), text(' '), wikilink('src:docs/x.md'));
    run({ type: 'root', children: [para] });
    expect(para.children![1]).toEqual(text(' '));
  });

  it('counts each drawn citation once per NFC path and forgets the previous run', () => {
    const root: MarkdownNode = {
      type: 'root',
      children: [paragraph(text('Fact '), wikilink('src:docs/x.md')), paragraph(text('Again '), wikilink('src:docs/x.md'), wikilink('src:docs/y.md'))],
    };
    let counts: ReadonlyMap<string, number> = new Map();
    const counted = readerTree((next) => { counts = next; });
    counted(root);
    counted(root);
    expect([...counts]).toEqual([['docs/x.md', 2], ['docs/y.md', 1]]);
  });

  describe('fixed wiki sections', () => {
    const words = { labels: new Map([['Summary', '요약'], ['Decisions', '결정'], ['Not in sources', '자료에 없는 내용']]), empty: '아직 없어요' };
    const heading = (depth: number, value: string): MarkdownNode => ({ type: 'heading', depth, children: [text(value)], data: { hProperties: { id: value.toLowerCase() } } });

    it('names a fixed section in the reader language and keeps its anchor', () => {
      const summary = heading(2, 'Summary');
      const root: MarkdownNode = { type: 'root', children: [summary, paragraph(text('Body.'))] };
      readerTree(() => {}, words)(root);
      expect(summary.children).toEqual([text('요약')]);
      expect(summary.data?.hProperties?.id).toBe('summary');
      expect(root.children).toHaveLength(2);
    });

    it('says a fixed section is empty when the next heading or the end follows it', () => {
      const root: MarkdownNode = { type: 'root', children: [heading(2, 'Decisions'), heading(2, 'Not in sources')] };
      readerTree(() => {}, words)(root);
      expect(root.children!.map((node) => node.type)).toEqual(['heading', 'paragraph', 'heading', 'paragraph']);
      expect(root.children![1]!.children).toEqual([text('아직 없어요')]);
    });

    it('leaves an empty section out of a page that owes no word on it, and keeps the ones with text', () => {
      const root: MarkdownNode = { type: 'root', children: [heading(2, 'Summary'), paragraph(text('Body.')), heading(2, 'Decisions'), heading(2, 'Not in sources')] };
      readerTree(() => {}, { ...words, empty: null })(root);
      expect(root.children!.map((node) => node.type)).toEqual(['heading', 'paragraph']);
    });

    it('leaves other headings, deeper headings and a sub-headed section untouched', () => {
      const own = heading(2, 'Background');
      const deep = heading(3, 'Summary');
      const root: MarkdownNode = { type: 'root', children: [own, deep, heading(2, 'Decisions'), heading(3, 'Rollout')] };
      readerTree(() => {}, words)(root);
      expect(own.children).toEqual([text('Background')]);
      expect(deep.children).toEqual([text('Summary')]);
      expect(root.children).toHaveLength(4);
    });
  });
});
