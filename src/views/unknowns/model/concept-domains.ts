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

/** The parts of the folder's derived ontology this reads (`deriveOntologyFromVault`). */
export interface OntologyGraph {
  nodes: ReadonlyArray<{ id: string; kind: string; title: string; display?: string; sourceSlug: string; hasOwnDocument: boolean }>;
  edges: ReadonlyArray<{ from: string; to: string; type: string }>;
}

/**
 * Each concept's domain from the same `contains` edges the map is built from, so a reference
 * resolves as it does there (slugified names, `domains/x` or `Billing`, either side declaring).
 * The map's rules decide: a capability sits under its first domain parent by id; an element under
 * its first capability's domain, else its first domain parent; anything deeper climbs its first
 * parent until a domain. Two domains listing one capability: the one whose id sorts first wins.
 *
 * O(n + e log e) for n nodes and e edges: parents are gathered once and sorted, and each node's
 * domain is resolved once and memoized; a climb marks what it visits, so a cycle ends.
 */
export function conceptDomains(graph: OntologyGraph): ConceptDomains {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node] as const));
  const parents = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.type !== 'contains' || !nodeById.has(edge.from) || !nodeById.has(edge.to)) continue;
    const list = parents.get(edge.to);
    if (list) list.push(edge.from);
    else parents.set(edge.to, [edge.from]);
  }
  for (const list of parents.values()) list.sort();
  const firstParentOfKind = (id: string, kind: string) => (parents.get(id) ?? []).find((parent) => nodeById.get(parent)?.kind === kind) ?? null;

  const resolved = new Map<string, string | null>();
  const resolving = new Set<string>();
  const domainIdOf = (id: string): string | null => {
    if (resolved.has(id)) return resolved.get(id)!;
    if (resolving.has(id)) return null;
    resolving.add(id);
    const kind = nodeById.get(id)?.kind;
    let domain: string | null;
    if (kind === 'domain') domain = id;
    else if (kind === 'capability') domain = firstParentOfKind(id, 'domain');
    else {
      const capability = kind === 'element' ? firstParentOfKind(id, 'capability') : null;
      const climb = capability ?? (kind === 'element' ? firstParentOfKind(id, 'domain') : null) ?? parents.get(id)?.[0] ?? null;
      domain = climb ? domainIdOf(climb) : null;
    }
    resolving.delete(id);
    resolved.set(id, domain);
    return domain;
  };

  const entries = new Map<string, DomainEntry>();
  for (const node of graph.nodes) {
    if (node.kind !== 'domain') continue;
    entries.set(node.id, { id: node.id, slug: node.hasOwnDocument ? node.sourceSlug : null, title: node.display || node.title });
  }
  const domainOf = new Map<string, DomainEntry>();
  for (const node of graph.nodes) {
    if (!node.hasOwnDocument) continue;
    const domain = domainIdOf(node.id);
    const entry = domain ? entries.get(domain) : undefined;
    if (entry) domainOf.set(node.sourceSlug, entry);
  }
  const order = [...entries.values()].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return { order, domainOf };
}
