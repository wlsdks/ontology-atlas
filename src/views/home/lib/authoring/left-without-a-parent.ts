import type { KnowledgeGraphEdge } from "@/entities/knowledge-graph";

/**
 * The concepts that stand in nothing once this concept's document is gone. One another document also
 * holds (`listedOnly` marks that document's line) moves in there, so it is not one of them.
 */
export function leftWithoutAParent(
  conceptId: string,
  edges: readonly Pick<KnowledgeGraphEdge, "type" | "from" | "to" | "listedOnly">[],
): Set<string> {
  const contains = edges.filter((edge) => edge.type === "contains");
  const left = new Set(contains.filter((edge) => !edge.listedOnly && edge.from === conceptId).map((edge) => edge.to));
  for (const edge of contains) if (edge.listedOnly) left.delete(edge.to);
  return left;
}
