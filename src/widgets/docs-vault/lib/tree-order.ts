import type { VaultDoc, VaultTreeNode } from '@/entities/docs-vault';
import { DOCS_TREE_GROUPS, DOCS_TREE_SORTS } from '@/shared/lib/navigation/screen-searches';

/**
 * Ordering contract for the docs sidebar tree: `group` (folders or documents first) and `sort`
 * (order within a group) are separate axes so combinations stay expressible. Kept in the URL for
 * shareable handoff (the route reads both, `screen-searches.ts`); defaults are omitted.
 */

export { DOCS_TREE_GROUPS, DOCS_TREE_SORTS };

export type DocsTreeSort = (typeof DOCS_TREE_SORTS)[number];

export const DEFAULT_DOCS_TREE_SORT: DocsTreeSort = 'name';

export type DocsTreeGroup = (typeof DOCS_TREE_GROUPS)[number];

export const DEFAULT_DOCS_TREE_GROUP: DocsTreeGroup = 'folders';

type DocsTreeRecencyIndex = ReadonlyMap<string, number>;

function parseUpdatedAt(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * One pass over the tree for modification times from the manifest, instead of lookups inside the
 * comparator. A folder uses its newest document's time.
 */
export function buildDocsTreeRecencyIndex(
  tree: VaultTreeNode,
  docsBySlug: ReadonlyMap<string, Pick<VaultDoc, 'updatedAt'>>,
): Map<string, number> {
  const recency = new Map<string, number>();

  const visit = (node: VaultTreeNode): number => {
    if (node.type === 'doc') {
      const updatedAt = node.slug ? docsBySlug.get(node.slug)?.updatedAt : undefined;
      const value = parseUpdatedAt(updatedAt);
      recency.set(node.path, value);
      return value;
    }
    let newest = 0;
    for (const child of node.children ?? []) {
      newest = Math.max(newest, visit(child));
    }
    recency.set(node.path, newest);
    return newest;
  };

  visit(tree);
  return recency;
}

const ownName = (node: VaultTreeNode): string => node.title ?? node.name;

export interface DocsTreeOrder {
  sort: DocsTreeSort;
  group: DocsTreeGroup;
  /** The name a row shows, which is the name it is sorted by; a node's own name when omitted. */
  shownName?: (node: VaultTreeNode) => string;
  /** The reader's language, whose alphabet orders the names. */
  locale?: string;
  recency?: DocsTreeRecencyIndex;
}

/**
 * Sorts one folder's children without touching `manifest.tree`, which several screens share. Group
 * always applies before sort.
 */
export function sortDocsTreeNodes(
  nodes: readonly VaultTreeNode[],
  { sort, group, recency, shownName = ownName, locale }: DocsTreeOrder,
): VaultTreeNode[] {
  const names = new Map(nodes.map((node) => [node, shownName(node)]));
  const { compare } = new Intl.Collator(locale);
  return nodes.toSorted((a, b) => {
    if (a.type !== b.type) {
      const foldersFirst = group === 'folders';
      const aIsDir = a.type === 'dir';
      return aIsDir === foldersFirst ? -1 : 1;
    }
    if (sort === 'recent' && recency) {
      const delta = (recency.get(b.path) ?? 0) - (recency.get(a.path) ?? 0);
      if (delta !== 0) return delta;
    }
    return compare(names.get(a)!, names.get(b)!);
  });
}
