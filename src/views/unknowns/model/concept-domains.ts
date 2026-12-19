import { domainAround, holderByConcept } from '@/entities/knowledge-graph';

/** A domain as the map draws it; `slug` is its own document's, `null` for a domain only named. */
export interface DomainEntry {
  id: string;
  slug: string | null;
  title: string;
}

/** The folder's domains in the map's order, and the domain that holds each concept document. */
export interface ConceptDomains {
  order: readonly DomainEntry[];
  /** By concept document slug; absent when no domain holds it. */
  domainOf: ReadonlyMap<string, DomainEntry>;
}

/** The parts of the folder's concepts and relations this reads. */
export interface OntologyGraph {
  nodes: ReadonlyArray<{ id: string; kind: string; title: string; display?: string; sourceSlug: string; hasOwnDocument: boolean }>;
  edges: ReadonlyArray<{ from: string; to: string; type: string; listedOnly?: true }>;
}

/**
 * Each concept's domain: the one around it, going up from holder to holder as Rust marked them, so
 * it is the domain the map draws it in and the INDEX counts it in. O(n + e) and the holders above
 * each concept.
 */
export function conceptDomains(graph: OntologyGraph): ConceptDomains {
  const kinds = new Map(graph.nodes.map((node) => [node.id, node.kind] as const));
  const holders = holderByConcept(graph.edges);

  const entries = new Map<string, DomainEntry>();
  for (const node of graph.nodes) {
    if (node.kind !== 'domain') continue;
    entries.set(node.id, { id: node.id, slug: node.hasOwnDocument ? node.sourceSlug : null, title: node.display || node.title });
  }
  const domainOf = new Map<string, DomainEntry>();
  for (const node of graph.nodes) {
    if (!node.hasOwnDocument) continue;
    const domain = domainAround(node.id, holders, (id) => kinds.get(id));
    const entry = domain ? entries.get(domain) : undefined;
    if (entry) domainOf.set(node.sourceSlug, entry);
  }
  const order = [...entries.values()].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return { order, domainOf };
}
