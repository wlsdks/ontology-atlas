/**
 * Full-detail agent handoff: one suggested MCP call chain, the same string the copy button
 * copies. Every call is written with the arguments its tool takes, so an agent can run the text as
 * it stands; `reachability` walks the direction the reach panel counts.
 */
/** How many steps out the reach panel counts. */
export type FullDetailReachDepth = 1 | 2 | 3;

export function formatFullDetailHandoffChain(
  slug: string,
  maxDepth: FullDetailReachDepth,
  /**
   * `get_concepts` finds no row for a concept with no document, so the chain creates the document first
   * under the raw reference name.
   */
  options: { documented?: boolean; kind?: string } = {},
): string {
  const named = JSON.stringify(slug);
  const first = options.documented === false
    ? `add_concepts({concepts:[{slug:${named}, kind:${JSON.stringify(options.kind ?? "element")}}]})`
    : `get_concepts({slugs:[${named}]})`;
  return [
    first,
    `find_backlinks({slug:${named}})`,
    `query_ontology({operation:"reachability", slug:${named}, direction:"outgoing", depth:${maxDepth}})`,
  ].join(" → ");
}
