import type { OntologyMapEdge } from "../../OntologyMap";

/**
 * Each contained node's drawn parent id: the concept that holds it, so what a chip opens is what
 * the census counts. Rust marks the containers that only list it (`listedOnly`). O(edges).
 */
export function resolveContainsParents(
  edges: readonly Pick<OntologyMapEdge, "kind" | "source" | "target" | "listedOnly">[],
): Map<string, string> {
  const parents = new Map<string, string>();
  for (const { kind, source, target, listedOnly } of edges) {
    if (kind === "contains" && !listedOnly && target !== source) parents.set(target, source);
  }
  return parents;
}
