import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { computeDegreeCentrality, computeDomainCensusRows, isContainmentRelation } from "@/entities/knowledge-graph";
import { compactOntologyDescription } from "@/shared/lib/concept-display/ontology-description";

const DOMAIN_DEFINITION_MAX_CHARS = 240;

export interface DomainElement {
  id: string;
  title: string;
}

export interface DomainCapability {
  id: string;
  title: string;
  /** The capability's own document, for "open the document"; null when it has none. */
  docSlug: string | null;
  /** Every element under the capability, nested ones included, as the census counts them. */
  elementCount: number;
  /** The elements the capability contains directly, degree descending, ties by title. */
  elements: DomainElement[];
}

export interface DomainCompositionRow {
  id: string;
  title: string;
  definition: string | null;
  capabilityCount: number;
  elementCount: number;
  total: number;
  /** Degree descending, ties by title; `id` makes each name a map deep link. */
  capabilities: DomainCapability[];
  /** Elements the domain contains directly, outside any capability. */
  looseElements: DomainElement[];
}

export interface ProjectDomainComposition {
  domains: DomainCompositionRow[];
  maxTotal: number;
}

/**
 * Counts come from `computeDomainCensusRows`, the census the map INDEX, insights and `/projects`
 * use, or the surfaces disagree; this module owns only the ranking and the row shape.
 */
export function buildProjectDomainComposition(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  projectSlug: string,
): ProjectDomainComposition {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const degrees = computeDegreeCentrality(nodes, edges);

  const projectDomainIds = new Set(
    nodes
      .filter((node) => node.kind === "domain" && node.projectIds.includes(projectSlug))
      .map((domain) => domain.id),
  );
  if (projectDomainIds.size === 0) return { domains: [], maxTotal: 0 };

  const rows = computeDomainCensusRows(nodes, edges, ["domain"], { collectCapabilityIds: true });
  const directElements = collectDirectElements(nodes, edges, nodeById, degrees);
  const elementsByCapability = new Map(
    computeDomainCensusRows(nodes, edges, ["capability"]).map((row) => [row.id, row.elementCount] as const),
  );

  const composed: DomainCompositionRow[] = rows
    .filter((row) => projectDomainIds.has(row.id))
    .map((row) => {
      const capabilities = (row.capabilityIds ?? [])
        .map((id) => nodeById.get(id))
        .filter((node): node is KnowledgeGraphNode => node !== undefined)
        .sort((a, b) => {
          const degreeDiff = (degrees.get(b.id) ?? 0) - (degrees.get(a.id) ?? 0);
          if (degreeDiff !== 0) return degreeDiff;
          return a.title.localeCompare(b.title);
        });
      return {
        id: row.id,
        title: row.title,
        definition: compactOntologyDescription(nodeById.get(row.id)?.summary, DOMAIN_DEFINITION_MAX_CHARS) ?? null,
        capabilityCount: row.capabilityCount,
        elementCount: row.elementCount,
        total: row.total,
        capabilities: capabilities.map((cap) => ({
          id: cap.id,
          title: cap.display ?? cap.title,
          docSlug: cap.hasOwnDocument === false ? null : (cap.evidenceIds[0] ?? null),
          elementCount: elementsByCapability.get(cap.id) ?? 0,
          elements: directElements.get(cap.id) ?? [],
        })),
        looseElements: directElements.get(row.id) ?? [],
      };
    });

  composed.sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));
  const maxTotal = composed.reduce((max, row) => Math.max(max, row.total), 0);

  return { domains: composed, maxTotal };
}

/**
 * Elements keyed by the concept that contains them first, the parent rule `computeDomainCensusRows`
 * uses, so a name listed under a capability is one the census counted there. O(edges + n log n).
 */
function collectDirectElements(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  nodeById: ReadonlyMap<string, KnowledgeGraphNode>,
  degrees: ReadonlyMap<string, number>,
): Map<string, DomainElement[]> {
  const ownerOf = new Map<string, string>();
  for (const edge of edges) {
    if (!isContainmentRelation(edge.type)) continue;
    const [parent, child] = edge.type === "belongs_to" ? [edge.to, edge.from] : [edge.from, edge.to];
    if (parent === child || !nodeById.has(parent) || !nodeById.has(child) || ownerOf.has(child)) continue;
    ownerOf.set(child, parent);
  }
  const byOwner = new Map<string, KnowledgeGraphNode[]>();
  for (const node of nodes) {
    if (node.kind !== "element") continue;
    const owner = ownerOf.get(node.id);
    if (owner === undefined) continue;
    const siblings = byOwner.get(owner);
    if (siblings) siblings.push(node);
    else byOwner.set(owner, [node]);
  }
  const result = new Map<string, DomainElement[]>();
  for (const [owner, elements] of byOwner) {
    elements.sort((a, b) => (degrees.get(b.id) ?? 0) - (degrees.get(a.id) ?? 0) || (a.display ?? a.title).localeCompare(b.display ?? b.title));
    result.set(owner, elements.map((element) => ({ id: element.id, title: element.display ?? element.title })));
  }
  return result;
}
