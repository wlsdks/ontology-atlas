import { flattenTree, type OntologyTreeNode } from "@/entities/knowledge-graph";

/**
 * Domain row subcounts and capacity meter, derived from the
 * same `buildOntologyTree` result the row renders so the numbers cannot drift.
 */
export interface DomainSubcounts {
  descendantCount: number;
  capabilityCount: number;
  elementCount: number;
}

export function computeDomainSubcounts(domain: OntologyTreeNode): DomainSubcounts {
  const descendants = flattenTree(domain.children);
  let capabilityCount = 0;
  let elementCount = 0;
  for (const entry of descendants) {
    if (entry.node.kind === "capability") capabilityCount += 1;
    else if (entry.node.kind === "element") elementCount += 1;
  }
  return { descendantCount: descendants.length, capabilityCount, elementCount };
}

export function computeMaxDomainDescendantCount(
  domains: readonly OntologyTreeNode[],
): number {
  let max = 0;
  for (const domain of domains) {
    const count = flattenTree(domain.children).length;
    if (count > max) max = count;
  }
  return max;
}
