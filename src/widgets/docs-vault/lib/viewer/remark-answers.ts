import type { MarkdownNode } from '@/shared/lib/library/citation-tree';

import { drawEdits, drawnEdit, type DrawnEdit } from './drawn-edits';

/** What a page that asks a document's question tells apart in its text. */
export interface DocumentAnswerMarks {
  /** The question's own line: drawn by the page's block instead while `struck` is null, else struck through over what it says. */
  question?: { statement: string; struck: string | null } | null;
  /** The dated marks Rust read in the document, each with the line drawn in its place. */
  settled?: ReadonlyMap<string, string>;
  /** A paragraph that names one of these is marked `data-cited`, for the page to set apart. */
  cited?: readonly string[];
  /** Words of the document as they stand in its file, each drawn with what would take their place. */
  edits?: readonly DrawnEdit[];
  /** Words an agent copied out, a bullet's mark too, whose paragraph is marked as `cited` ones are. */
  named?: string;
}

const textOf = (node: MarkdownNode): string => node.value ?? node.children?.map(textOf).join('') ?? '';
/** One line without Markdown's own marks, which the tree's text no longer holds. */
const plain = (text: string) => text.replace(/[`*_\\]/g, '').replace(/\s+/g, ' ').trim();

/** A short list draws its items' paragraphs without an element of their own, which would lose the mark. */
function marked(block: MarkdownNode, isInItem: boolean, marks: Record<string, ''>): MarkdownNode {
  const data = { ...block.data, hProperties: { ...block.data?.hProperties, ...marks } };
  return isInItem ? { ...block, type: 'markedLine', data: { ...data, hName: 'div' } } : { ...block, data };
}

const EDITED = { 'data-cited': '', 'data-edited': '' } as const;

/** The whole paragraph `block` is; an item the document asks with holds nothing else. */
const isLine = (block: MarkdownNode, line: string) => (block.type === 'paragraph' || block.type === 'listItem') && plain(textOf(block)) === line;

/** Takes `stamp` off the end of an answer's words. */
function withoutStamp(nodes: readonly MarkdownNode[], stamp: string): MarkdownNode[] {
  let left = stamp;
  const kept = [...nodes];
  while (left.length > 0 && kept.length > 0) {
    const last = kept.pop()!;
    const value = (last.value ?? '').trimEnd();
    if (last.type !== 'text') return [...nodes];
    if (value.length > left.length) {
      if (!value.endsWith(left)) return [...nodes];
      return [...kept, { ...last, value: value.slice(0, -left.length).trimEnd() }];
    }
    if (!left.endsWith(value)) return [...nodes];
    left = left.slice(0, left.length - value.length).trimEnd();
  }
  return kept;
}

/**
 * Draws a document as the page that asks its question needs it: the question's line is left to the
 * page or struck through, a list and a heading left with nothing go with it, and an answer stands
 * apart with its day instead of its English mark. O(nodes).
 */
export function remarkAnswers({ question, settled = new Map(), cited = [], edits = [], named }: DocumentAnswerMarks) {
  const line = question ? plain(question.statement) : null;
  const namedWords = named ? plain(named.replace(/^\s*(?:[-+*]|\d+[.)])\s+/, '').replace(/…$/, '')) : null;
  let source = '';
  const placed = new Set<DrawnEdit>();
  const drawn = (block: MarkdownNode, isInItem = false): MarkdownNode[] => {
    if (line !== null && isLine(block, line)) {
      if (question!.struck === null) return [];
      const struck: MarkdownNode = { type: 'struck', data: { hName: 'del' }, children: block.type === 'listItem' ? block.children?.flatMap((child) => child.children ?? []) : block.children };
      const words: MarkdownNode = { type: 'paragraph', data: { hProperties: { 'data-asked-line': '' } }, children: [struck] };
      const note: MarkdownNode = { type: 'paragraph', data: { hProperties: { 'data-asked-note': '' } }, children: [{ type: 'text', value: question!.struck }] };
      return [block.type === 'listItem' ? { ...block, spread: true, children: [words, note] } as MarkdownNode : { type: 'struckLine', data: { hName: 'div' }, children: [words, note] }];
    }
    if (block.type === 'paragraph' && block.children) {
      const text = textOf(block).trimEnd();
      for (const [stamp, says] of settled) {
        if (text.endsWith(stamp)) return [{ type: 'settled', data: { hName: 'figure', hProperties: { title: says } }, children: withoutStamp(block.children, stamp) }];
      }
      const edited = drawEdits(block, source, edits);
      if (edited !== null) {
        for (const edit of edited.drawn) placed.add(edit);
        return [marked(edited.block, isInItem, EDITED)];
      }
      return cited.some((name) => text.includes(name)) || (namedWords && plain(text).includes(namedWords)) ? [marked(block, isInItem, { 'data-cited': '' })] : [block];
    }
    if (!block.children) return [block];
    const children = block.children.flatMap((child) => drawn(child, block.type === 'listItem'));
    return children.length === 0 && block.children.length > 0 && block.type === 'list' ? [] : [{ ...block, children }];
  };
  return (tree: MarkdownNode, file?: { value: unknown }) => {
    source = String(file?.value ?? '');
    placed.clear();
    const before = tree.children ?? [];
    const blocks = before.map((block) => drawn(block));
    tree.children = blocks.flatMap((block, index) => {
      const own = before[index]!;
      if (own.type !== 'heading') return block;
      const next = blocks.findIndex((_, at) => at > index && before[at]!.type === 'heading');
      const section = [...blocks.keys()].slice(index + 1, next === -1 ? undefined : next);
      const isEmptied = section.length > 0 && section.every((at) => blocks[at]!.length === 0);
      return isEmptied ? [] : block;
    });
    // A heading, a table or two paragraphs at once are not drawn into, so such an edit stands over the text.
    const apart = edits.filter((edit) => !placed.has(edit) && source.includes(edit.passage));
    tree.children.unshift(...apart.map((edit) => marked({ type: 'paragraph', children: drawnEdit(edit) }, false, EDITED)));
  };
}
