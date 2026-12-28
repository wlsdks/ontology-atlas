import type { DomainCensusRow, OntologyTreeNode } from "./ontology-tree-node";

const conceptsInside = (entry: OntologyTreeNode): number =>
  entry.children.reduce((count, child) => count + 1 + conceptsInside(child), 0);

/**
 * How many concepts one of the concept list holds through any number of steps: Rust's count for a
 * domain or a project, and what stands under it in the list for any other. Null when nothing does.
 */
export function heldCount(entry: OntologyTreeNode, census: ReadonlyMap<string, DomainCensusRow> | null): number | null {
  return census?.get(entry.node.id)?.total ?? (entry.children.length > 0 ? conceptsInside(entry) : null);
}
