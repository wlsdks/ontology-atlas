import { describe, expect, it } from 'vitest';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

import type { MarkdownNode } from '@/shared/lib/library/citation-tree';
import { remarkAnswers, type DocumentAnswerMarks } from './remark-answers';

const TEXT = `# Refund

Pays back.

## Includes

- Card refunds. (a person's answer, 2026-12-28)

## Uncertainty

- Who decides \`points\`
  after a refund?
`;

function drawn(text: string, marks: DocumentAnswerMarks): string[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(text) as unknown as MarkdownNode;
  remarkAnswers(marks)(tree);
  const says = (node: MarkdownNode): string => node.value ?? node.children?.map(says).join('') ?? '';
  const lines = (node: MarkdownNode): string[] =>
    node.children && ['root', 'list', 'listItem', 'struckLine'].includes(node.type) ? node.children.flatMap(lines) : [`${node.data?.hName ?? node.type}${node.data?.hProperties?.title ? ` ${String(node.data.hProperties.title)}` : ''}: ${says(node)}`];
  return lines(tree);
}

const statement = 'Who decides `points` after a refund?';

describe('a document drawn by the page that asks its question', () => {
  it('leaves the question to the page, with the heading it stood alone under', () => {
    expect(drawn(TEXT, { question: { statement, struck: null } })).toEqual(['heading: Refund', 'paragraph: Pays back.', 'heading: Includes', "paragraph: Card refunds. (a person's answer, 2026-12-28)"]);
    expect(drawn(`${TEXT}- Read the ledger.\n`, { question: { statement, struck: null } }).slice(-2)).toEqual(['heading: Uncertainty', 'paragraph: Read the ledger.']);
  });

  it('marks only the paragraph that names a cited place', () => {
    const tree = unified().use(remarkParse).parse('Charges once (`src/pay.ts:L3-L5`).\n\nSee `src/pay.ts`.\n') as unknown as MarkdownNode;
    remarkAnswers({ cited: ['src/pay.ts:L'] })(tree);
    expect(tree.children!.map((block) => block.data?.hProperties)).toEqual([{ 'data-cited': '' }, undefined]);
  });

  it('strikes the line once an answer is typed, over what recording it does', () => {
    expect(drawn(TEXT, { question: { statement, struck: 'This line goes.' } }).slice(-3)).toEqual(['heading: Uncertainty', 'paragraph: Who decides points\n  after a refund?'.replace('\n  ', '\n'), 'paragraph: This line goes.']);
    const answered = TEXT.replace('refund?\n', "refund?\n  Maybe. (a person's answer, 2026-12-01)\n");
    expect(drawn(answered, { question: { statement, struck: null } }).at(-1), 'an earlier answer beneath it stays').toContain('Maybe.');
  });

  it('sets a settled answer apart, its English mark said as a day', () => {
    const settled = new Map([["(a person's answer, 2026-12-28)", 'Answered Dec 28']]);
    expect(drawn(TEXT, { settled })[3]).toBe('figure Answered Dec 28: Card refunds.');
    expect(drawn(TEXT, { settled: new Map([["(a person's answer, 2026-12-27)", 'x']]) })[3]).toMatch(/^paragraph/);
  });
});

describe('a proposed correction', () => {
  const source = 'Writes with care.\n\n- The checkpoint every `write` waits at. See [the rule](rule.md) first.\n- One lock.\n';
  const blocks = (marks: DocumentAnswerMarks) => {
    const tree = unified().use(remarkParse).use(remarkGfm).parse(source) as unknown as MarkdownNode;
    remarkAnswers(marks)(tree, { value: source });
    return tree.children![1]!.children![0]!.children![0]!;
  };

  it('stands in its own paragraph, and what is beside it keeps its marks', () => {
    const paragraph = blocks({ edits: [{ passage: 'every `write` waits at.', replacement: 'every `write` but a preview waits at.' }] });
    expect(paragraph.data?.hProperties).toHaveProperty('data-edited');
    expect(paragraph.children!.map(({ type, data }) => data?.hName ?? type)).toEqual(['text', 'text', 'inlineCode', 'text', 'ins', 'text', 'text', 'link', 'text']);
  });

  it('is left to the page where the document no longer says it', () => {
    expect(blocks({ edits: [{ passage: 'gone', replacement: 'here' }] }).data).toBeUndefined();
  });

  it('stands over the text where it cannot be drawn into its own place', () => {
    const table = '| Limit |\n| --- |\n| Over 500 |\n';
    const tree = unified().use(remarkParse).use(remarkGfm).parse(table) as unknown as MarkdownNode;
    remarkAnswers({ edits: [{ passage: 'Over 500', replacement: 'Over 200' }, { passage: 'gone', replacement: 'here' }] })(tree, { value: table });
    expect(tree.children!.map(({ type }) => type)).toEqual(['paragraph', 'table']);
    expect(tree.children![0]!.children!.map(({ data }) => data?.hName)).toEqual([undefined, 'del', 'ins']);
  });

  it('marks the paragraph an agent named, whose words may be cut', () => {
    expect(blocks({ named: 'The checkpoint every `write`…' }).data?.hProperties).toHaveProperty('data-cited');
    expect(blocks({ named: '- The checkpoint every `write`' }).data?.hProperties, 'copied with its bullet').toHaveProperty('data-cited');
  });
});
