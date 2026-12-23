import { citedPathOf, isBlank, type MarkdownNode } from '@/shared/lib/library/citation-tree';
import { parseWikilinkHref } from '@/shared/lib/library/source-citation';

/** Whether a link node opens a page or a concept: a wikilink that cites no source. */
const isPageLink = (node: MarkdownNode) =>
  node.type === 'link' && Boolean(node.url && parseWikilinkHref(node.url)?.rawSlug) && citedPathOf(node) === null;

const LINK_SEPARATOR_CLASS = 'text-[color:var(--color-text-tertiary)]';
const EMPTY_SECTION_CLASS = 'text-body text-[color:var(--color-text-tertiary)]';

/** How the reader names a wiki page's five fixed sections, and what it says under one left empty. */
export interface WikiSectionWords {
  labels: ReadonlyMap<string, string>;
  empty: string;
}

const plainText = (node: MarkdownNode): string =>
  node.type === 'text' ? node.value ?? '' : (node.children ?? []).map(plainText).join('');

/**
 * A level-2 heading that is one of the fixed sections reads in the reader's language (its anchor
 * keeps the file's English slug), and one with nothing before the next heading says so. O(n) in
 * the top-level nodes.
 */
function nameSections(root: MarkdownNode, words: WikiSectionWords) {
  const children = root.children ?? [];
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const node = children[index]!;
    if (node.type !== 'heading' || node.depth !== 2) continue;
    const label = words.labels.get(plainText(node).trim());
    if (!label) continue;
    node.children = [{ type: 'text', value: label }];
    const next = children[index + 1];
    if (next === undefined || (next.type === 'heading' && (next.depth ?? 6) <= 2)) {
      children.splice(index + 1, 0, {
        type: 'paragraph',
        children: [{ type: 'text', value: words.empty }],
        data: { hProperties: { className: [EMPTY_SECTION_CLASS], dataWikiSectionEmpty: '' } },
      });
    }
  }
}

/**
 * The Library reader's tree step, after the wikilink rewrite and before rendering; the file is never
 * changed. Whitespace between two page or concept links becomes a " · " that belongs to neither, and
 * with `sectionWords`, the fixed sections read in the reader's language.
 */
export function readerTree(
  onCounted: (counts: ReadonlyMap<string, number>) => void,
  sectionWords?: WikiSectionWords,
) {
  const counts = new Map<string, number>();
  const separate = (children: MarkdownNode[]) => {
    for (let index = 1; index < children.length - 1; index += 1) {
      if (!isBlank(children[index]!)) continue;
      if (!isPageLink(children[index - 1]!) || !isPageLink(children[index + 1]!)) continue;
      children[index] = {
        type: 'text',
        value: ' · ',
        data: { hName: 'span', hProperties: { className: [LINK_SEPARATOR_CLASS], dataLinkSeparator: '' } },
      };
    }
  };
  const visit = (node: MarkdownNode) => {
    const path = citedPathOf(node)?.normalize('NFC');
    if (path !== undefined) counts.set(path, (counts.get(path) ?? 0) + 1);
    if (!node.children) return;
    separate(node.children);
    for (const child of node.children) visit(child);
  };
  return (tree: MarkdownNode) => {
    counts.clear();
    if (sectionWords) nameSections(tree, sectionWords);
    visit(tree);
    onCounted(new Map(counts));
  };
}
