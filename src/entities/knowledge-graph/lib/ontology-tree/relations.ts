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
