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
  const first = options.documented === false
    ? `add_concepts({concepts:[{slug:"${slug}", kind:"${options.kind ?? "element"}"}]})`
    : `get_concepts({slugs:["${slug}"]})`;
  return [
    first,
    `find_backlinks({slug:"${slug}"})`,
    `query_ontology({operation:"reachability", slug:"${slug}", direction:"outgoing", depth:${maxDepth}})`,
  ].join(" → ");
}
