import type { MarkdownNode } from '@/shared/lib/library/citation-tree';

/** Where a page's own block stands in a document's text: right under its title, or under its first paragraph. */
export type InsetPlace = 'title' | 'lead';

/**
 * Gives the text one seat for a block of the page around it, drawn as `aside`: no Markdown writes that
 * element, since raw HTML is not rendered. A text without a title seats it first, and one whose first
 * section starts before any paragraph seats it under the title. O(top-level blocks).
 */
export function remarkInset(place: InsetPlace) {
  return (tree: MarkdownNode) => {
    const blocks = tree.children ?? [];
    const title = blocks.findIndex((block) => block.type === 'heading');
    const underTitle = title !== -1 && blocks[title]!.depth === 1 ? title + 1 : 0;
    const rest = blocks.slice(underTitle);
    const section = rest.findIndex((block) => block.type === 'heading');
    const lead = rest.slice(0, section === -1 ? undefined : section).findIndex((block) => block.type === 'paragraph');
    const at = underTitle + (place === 'lead' ? lead + 1 : 0);
    tree.children = [...blocks.slice(0, at), { type: 'inset', data: { hName: 'aside' }, children: [] }, ...blocks.slice(at)];
  };
}
