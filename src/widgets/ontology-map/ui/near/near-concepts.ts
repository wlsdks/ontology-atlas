import { isContainmentRelation, isMapConcept, type KnowledgeGraphEdge, type KnowledgeGraphNode } from '@/entities/knowledge-graph';

export interface NearConcepts {
  nodes: readonly KnowledgeGraphNode[];
  edges: readonly KnowledgeGraphEdge[];
}

/** A map of more concepts than this names too few of them beside a document; past it only what the concept relates to is drawn. */
const ROOM = 60;
/** Fewer dots than this say nothing the document does not. */
const FEWEST = 3;

/**
 * What stands round one concept on the map: its domain with the capabilities in it, and the concepts it
 * relates to, either way, with theirs, each with a document to read. Null when that is no picture: a concept outside every domain, or
 * one with nothing beside it. O(concepts + relations).
 */
export function nearConcepts({ nodes, edges }: NearConcepts, id: string): NearConcepts | null {
  const byId = new Map(nodes.filter((node) => isMapConcept(node) && node.hasOwnDocument !== false).map((node) => [node.id, node]));
  if (!byId.has(id)) return null;
  const parentOf = new Map<string, string>();
  const related = new Set([id]);
  for (const { from, to, type, listedOnly } of edges) {
    if (isContainmentRelation(type)) {
      const [parent, child] = type === 'belongs_to' ? [to, from] : [from, to];
      if (!listedOnly && byId.has(parent) && !parentOf.has(child)) parentOf.set(child, parent);
    } else if (from === id || to === id) related.add(from === id ? to : from);
  }
  const drawn = new Set<string>();
  const domains = new Set<string>();
  for (const one of related) {
    const seen = new Set<string>();
    for (let at: string | undefined = one; at !== undefined && !seen.has(at); at = parentOf.get(at)) {
      seen.add(at);
      const kind = byId.get(at)?.kind;
      if (kind === undefined || kind === 'project') break;
      drawn.add(at);
      if (kind === 'domain') {
        domains.add(at);
        break;
      }
    }
  }
  if (domains.size === 0) return null;
  const members = [...byId.values()].filter(({ id: each, kind }) => kind === 'capability' && domains.has(parentOf.get(each) ?? ''));
  if (new Set([...drawn, ...members.map((node) => node.id)]).size <= ROOM) for (const { id: each } of members) drawn.add(each);
  if (drawn.size < FEWEST) return null;
  return { nodes: nodes.filter((node) => drawn.has(node.id)), edges: edges.filter(({ from, to }) => drawn.has(from) && drawn.has(to)) };
}
