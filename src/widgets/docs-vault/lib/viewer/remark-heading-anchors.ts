import { githubAnchorSlug } from '@/shared/lib/library/github-anchor-slug';
import { createUniqueSlugger, headingAnchorSlug } from '@/shared/lib/vault-document/heading-anchor';
import type { MarkdownNode } from '@/shared/lib/library/citation-tree';

function textOf(node: MarkdownNode): string {
  if (node.value !== undefined) return node.value;
  if (node.type === 'image') return (node as { alt?: string }).alt ?? '';
  return (node.children ?? []).map(textOf).join('');
}

function visitHeadings(node: MarkdownNode, visit: (heading: MarkdownNode) => void): void {
  if (node.type === 'heading') {
    visit(node);
    return;
  }
  for (const child of node.children ?? []) visitHeadings(child, visit);
}

/**
 * Gives every heading its id by the outline's rule (`headingAnchorSlug`), counted per document so a
 * repeated heading still has an anchor of its own. Where GitHub's rule gives another id, an empty
 * span carries that one too, so a link written for either surface lands.
 */
export function remarkHeadingAnchors() {
  return (tree: MarkdownNode) => {
    const anchorOf = createUniqueSlugger(headingAnchorSlug);
    const githubAnchorOf = createUniqueSlugger(githubAnchorSlug);
    visitHeadings(tree, (heading) => {
      const text = textOf(heading);
      const id = anchorOf(text);
      const githubId = githubAnchorOf(text);
      heading.data = { ...heading.data, hProperties: { ...heading.data?.hProperties, ...(id ? { id } : {}) } };
      if (githubId && githubId !== id) {
        heading.children = [
          { type: 'headingAlias', data: { hName: 'span', hProperties: { id: githubId, ariaHidden: 'true' } } },
          ...(heading.children ?? []),
        ];
      }
    });
  };
}

/** Leaves out the notes written between `<!--` and `-->`, which are for whoever edits the file. */
export function remarkWithoutComments() {
  const strip = (node: MarkdownNode): void => {
    node.children = node.children?.filter((child) => !(child.type === 'html' && /^\s*<!--[\s\S]*-->\s*$/.test(child.value ?? '')));
    node.children?.forEach(strip);
  };
  return strip;
}

/**
 * Takes the first top-level heading out of the body, for a page that draws it as its own title; given
 * the page's `title`, only a heading that says the same.
 */
export function remarkWithoutTitle(title?: string) {
  return (tree: MarkdownNode) => {
    const at = tree.children?.findIndex((node) => node.type === 'heading' && node.depth === 1) ?? -1;
    if (at !== -1 && (title === undefined || textOf(tree.children![at]!).trim() === title.trim())) tree.children = tree.children!.filter((_, index) => index !== at);
  };
}
