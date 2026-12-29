import type { MarkdownNode } from '@/shared/lib/library/citation-tree';

/** What a page that asks a document's question tells apart in its text. */
export interface DocumentAnswerMarks {
  /** The question's own line: drawn by the page's block instead while `struck` is null, else struck through over what it says. */
  question?: { statement: string; struck: string | null } | null;
  /** The dated marks Rust read in the document, each with the line drawn in its place. */
  settled?: ReadonlyMap<string, string>;
  /** A paragraph that names one of these is marked `data-cited`, for the page to set apart. */
  cited?: readonly string[];
}

const textOf = (node: MarkdownNode): string => node.value ?? node.children?.map(textOf).join('') ?? '';
/** One line without Markdown's own marks, which the tree's text no longer holds. */
const plain = (text: string) => text.replace(/[`*_\\]/g, '').replace(/\s+/g, ' ').trim();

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
export function remarkAnswers({ question, settled = new Map(), cited = [] }: DocumentAnswerMarks) {
  const line = question ? plain(question.statement) : null;
  const drawn = (block: MarkdownNode): MarkdownNode[] => {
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
      return cited.some((name) => text.includes(name)) ? [{ ...block, data: { ...block.data, hProperties: { ...block.data?.hProperties, 'data-cited': '' } } }] : [block];
    }
    if (!block.children) return [block];
    const children = block.children.flatMap(drawn);
    return children.length === 0 && block.children.length > 0 && block.type === 'list' ? [] : [{ ...block, children }];
  };
  return (tree: MarkdownNode) => {
    const before = tree.children ?? [];
    const blocks = before.map(drawn);
    tree.children = blocks.flatMap((block, index) => {
      const own = before[index]!;
      if (own.type !== 'heading') return block;
      const next = blocks.findIndex((_, at) => at > index && before[at]!.type === 'heading');
      const section = [...blocks.keys()].slice(index + 1, next === -1 ? undefined : next);
      const isEmptied = section.length > 0 && section.every((at) => blocks[at]!.length === 0);
      return isEmptied ? [] : block;
    });
  };
}
