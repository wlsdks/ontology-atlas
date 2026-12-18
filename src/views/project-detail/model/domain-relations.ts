import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { isContainmentRelation } from "@/entities/knowledge-graph";
import type { DomainCompositionRow } from "./domain-composition";

/** Each concept's first container, the parent rule Rust counts every domain by. O(edges). */
function firstContainers(edges: readonly KnowledgeGraphEdge[], nodeById: ReadonlyMap<string, KnowledgeGraphNode>): Map<string, string> {
  const ownerOf = new Map<string, string>();
  for (const edge of edges) {
    if (!isContainmentRelation(edge.type)) continue;
    const [parent, child] = edge.type === "belongs_to" ? [edge.to, edge.from] : [edge.from, edge.to];
    if (parent === child || !nodeById.has(parent) || !nodeById.has(child) || ownerOf.has(child)) continue;
    ownerOf.set(child, parent);
  }
  return ownerOf;
}

/** Containment deeper than this is a cycle or malformed data, never a real nesting. */
const MAX_CONTAINMENT_DEPTH = 64;

export interface ConceptPair {
  from: string;
  to: string;
}

export interface DomainRelationPair {
  /** The domain most of the pair's relations start from; ties go to the larger domain. */
  from: { id: string; title: string };
  to: { id: string; title: string };
  /** Distinct concept pairs related across the two domains. */
  count: number;
  /** Their names, the `from` domain's concept first, in edge order. */
  concepts: ConceptPair[];
}

export interface DomainRelations {
  pairs: DomainRelationPair[];
  /** Every cross-domain concept pair, summed over `pairs`. */
  total: number;
}

/**
 * The relations that cross from one of the project's domains to another, counted per domain pair:
 * every non-containment edge whose two ends sit (through containment) in different domains, each
 * concept pair once whatever its direction or type. O(edges + nodes × depth + p log p) for p pairs.
 */
export function buildDomainRelations(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  domains: readonly DomainCompositionRow[],
): DomainRelations {
  if (domains.length < 2) return { pairs: [], total: 0 };
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const rankOf = new Map(domains.map((domain, index) => [domain.id, index] as const));
  const ownerOf = firstContainers(edges, nodeById);
  const domainCache = new Map<string, string | null>();
  const domainOf = (id: string): string | null => {
    const known = domainCache.get(id);
    if (known !== undefined) return known;
    let current: string | undefined = id;
    let found: string | null = null;
    for (let depth = 0; current !== undefined && depth < MAX_CONTAINMENT_DEPTH; depth += 1) {
      if (rankOf.has(current)) {
        found = current;
        break;
      }
      current = ownerOf.get(current);
    }
    domainCache.set(id, found);
    return found;
  };
  const nameOf = (id: string) => {
    const node = nodeById.get(id);
    return node ? (node.display ?? node.title) : id;
  };

  interface Tally {
    low: string;
    high: string;
    lowFirst: number;
    seen: Set<string>;
    /** Oriented low domain first, then turned with the pair. */
    concepts: ConceptPair[];
  }
  const tallies = new Map<string, Tally>();
  for (const edge of edges) {
    if (isContainmentRelation(edge.type) || edge.from === edge.to) continue;
    const fromDomain = domainOf(edge.from);
    const toDomain = domainOf(edge.to);
    if (fromDomain === null || toDomain === null || fromDomain === toDomain) continue;
    const [low, high] = rankOf.get(fromDomain)! < rankOf.get(toDomain)! ? [fromDomain, toDomain] : [toDomain, fromDomain];
    const key = `${low}\u0000${high}`;
    let tally = tallies.get(key);
    if (!tally) tallies.set(key, (tally = { low, high, lowFirst: 0, seen: new Set(), concepts: [] }));
    const conceptKey = edge.from < edge.to ? `${edge.from}\u0000${edge.to}` : `${edge.to}\u0000${edge.from}`;
    if (tally.seen.has(conceptKey)) continue;
    tally.seen.add(conceptKey);
    tally.lowFirst += fromDomain === low ? 1 : -1;
    const [lowEnd, highEnd] = fromDomain === low ? [edge.from, edge.to] : [edge.to, edge.from];
    tally.concepts.push({ from: nameOf(lowEnd), to: nameOf(highEnd) });
  }

  const titleOf = (id: string) => domains[rankOf.get(id)!].title;
  const pairs = [...tallies.values()]
    .map((tally): DomainRelationPair => {
      const [from, to] = tally.lowFirst >= 0 ? [tally.low, tally.high] : [tally.high, tally.low];
      return {
        from: { id: from, title: titleOf(from) },
        to: { id: to, title: titleOf(to) },
        count: tally.seen.size,
        concepts: tally.concepts.map((pair) => (tally.lowFirst >= 0 ? pair : { from: pair.to, to: pair.from })),
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        Math.min(rankOf.get(a.from.id)!, rankOf.get(a.to.id)!) - Math.min(rankOf.get(b.from.id)!, rankOf.get(b.to.id)!) ||
        Math.max(rankOf.get(a.from.id)!, rankOf.get(a.to.id)!) - Math.max(rankOf.get(b.from.id)!, rankOf.get(b.to.id)!),
    );
  return { pairs, total: pairs.reduce((sum, pair) => sum + pair.count, 0) };
}
