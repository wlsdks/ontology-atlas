import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "../../model";

/** `childId → parentId` over containment edges, first parent winning. */
export function buildContainmentParents(
  edges: readonly KnowledgeGraphEdge[],
  nodeById: ReadonlyMap<string, KnowledgeGraphNode>,
): Map<string, string> {
  const parentOf = new Map<string, string>();
  for (const edge of edges) {
    let parentId: string | undefined;
    let childId: string | undefined;
    if (edge.type === "contains") {
      parentId = edge.from;
      childId = edge.to;
    } else if (edge.type === "belongs_to") {
      parentId = edge.to;
      childId = edge.from;
    }
    if (!parentId || !childId) continue;
    if (!nodeById.has(parentId) || !nodeById.has(childId) || parentId === childId) continue;
    if (parentOf.has(childId)) continue;
    parentOf.set(childId, parentId);
  }
  return parentOf;
}

/** Nearest domain ancestor (a domain is its own); null without one or on a broken chain. */
export function nearestDomainId(
  node: KnowledgeGraphNode,
  parentOf: ReadonlyMap<string, string>,
  nodeById: ReadonlyMap<string, KnowledgeGraphNode>,
): string | null {
  if (node.kind === "domain") return node.id;
  const visited = new Set<string>([node.id]);
  let current = parentOf.get(node.id);
  while (current) {
    if (visited.has(current)) return null;
    visited.add(current);
    const parent = nodeById.get(current);
    if (!parent) return null;
    if (parent.kind === "domain") return parent.id;
    current = parentOf.get(current);
  }
  return null;
}
