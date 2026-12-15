import type { OntologyTreeNode } from "./ontology-tree-node";

/**
 * How many rows of the tree are among the concepts a name search matched; ancestors kept for
 * structure are not counted. O(n) over the tree.
 */
export function countMatchedTreeNodes(
  roots: readonly OntologyTreeNode[],
  matchedIds: ReadonlySet<string>,
): number {
  let count = 0;
  const walk = (node: OntologyTreeNode): void => {
    if (matchedIds.has(node.node.id)) count += 1;
    for (const child of node.children) walk(child);
  };
  for (const root of roots) walk(root);
  return count;
}

/**
 * Folds the tree to the concepts a name search matched (Rust answers the set): each match with
 * every descendant, and the ancestors that lead to it. One O(n) pass.
 */
export function filterTreeByMatches(
  roots: readonly OntologyTreeNode[],
  matchedIds: ReadonlySet<string>,
): OntologyTreeNode[] {
  function visit(node: OntologyTreeNode): OntologyTreeNode | null {
    if (matchedIds.has(node.node.id)) return { ...node, children: node.children };
    const filteredChildren = node.children
      .map(visit)
      .filter((c): c is OntologyTreeNode => c !== null);
    return filteredChildren.length > 0 ? { ...node, children: filteredChildren } : null;
  }

  return roots
    .map(visit)
    .filter((n): n is OntologyTreeNode => n !== null);
}

/**
 * Drops a kind with its whole subtree from a display tree (no ancestor preservation). Counts must
 * come from the full graph, not this output.
 */
export function filterTreeExcludeKind(
  roots: readonly OntologyTreeNode[],
  kind: string,
): OntologyTreeNode[] {
  function visit(node: OntologyTreeNode): OntologyTreeNode | null {
    if (node.node.kind === kind) return null;
    const filteredChildren = node.children
      .map(visit)
      .filter((c): c is OntologyTreeNode => c !== null);
    return { ...node, children: filteredChildren };
  }

  return roots
    .map(visit)
    .filter((n): n is OntologyTreeNode => n !== null);
}

/** Keeps nodes in `ids` and their ancestors, but only the matching descendants; empty `ids` → []. */
export function filterTreeByNodeIds(
  roots: readonly OntologyTreeNode[],
  ids: ReadonlySet<string>,
): OntologyTreeNode[] {
  if (ids.size === 0) return [];

  function visit(node: OntologyTreeNode): OntologyTreeNode | null {
    const match = ids.has(node.node.id);
    const filteredChildren = node.children
      .map(visit)
      .filter((c): c is OntologyTreeNode => c !== null);

    // Even a match hides its unchanged children.
    if (match || filteredChildren.length > 0) {
      return { ...node, children: filteredChildren };
    }
    return null;
  }

  return roots
    .map(visit)
    .filter((n): n is OntologyTreeNode => n !== null);
}
