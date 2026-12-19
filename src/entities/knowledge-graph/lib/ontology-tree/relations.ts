const CONTAINMENT_RELATION_TYPES = new Set(["contains", "belongs_to"]);

/** The single containment test for coupling, projectIds BFS, edge kinds and filters. */
export function isContainmentRelation(type: string): boolean {
  return CONTAINMENT_RELATION_TYPES.has(type);
}

/** `related_to` from derivation and `relates` from MCP are both listed. */
const SYMMETRIC_RELATION_TYPES = new Set(["related_to", "relates"]);

/** Whether the map may draw a directional taper; unknown types stay directional. */
export function isDirectionalRelation(type: string): boolean {
  return !SYMMETRIC_RELATION_TYPES.has(type);
}

/**
 * The concept that holds each one. Rust decides which of the files that list a concept holds it
 * (`open-folder/src/holders.rs`) and marks the others' relations. O(edges).
 */
export function holderByConcept(
  edges: Iterable<{ from: string; to: string; type: string; listedOnly?: true }>,
): Map<string, string> {
  const holders = new Map<string, string>();
  for (const { from, to, type, listedOnly } of edges) {
    if (type === "contains" && !listedOnly && from !== to) holders.set(to, from);
  }
  return holders;
}

/** The domain `id` is or sits in, through any number of holders; `null` in none. O(holders above it). */
export function domainAround(
  id: string,
  holders: ReadonlyMap<string, string>,
  kindOf: (id: string) => string | undefined,
): string | null {
  const passed = new Set<string>();
  for (let at: string | undefined = id; at !== undefined && !passed.has(at); at = holders.get(at)) {
    if (kindOf(at) === "domain") return at;
    passed.add(at);
  }
  return null;
}
