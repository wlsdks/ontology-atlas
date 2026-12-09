import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { computeDegreeCentrality, computeDomainCensusRows, isContainmentRelation } from "@/entities/knowledge-graph";
import { compactOntologyDescription } from "@/shared/lib/concept-display/ontology-description";

const DOMAIN_DEFINITION_MAX_CHARS = 240;

export interface DomainElement {
  id: string;
  title: string;
  /** The element's own document, where its code path is written; null when it has none. */
  docSlug: string | null;
}

export interface DomainCapability {
  id: string;
  title: string;
  /** The capability's own document, for "open the document"; null when it has none. */
  docSlug: string | null;
  /** Every element under the capability, nested ones included, as the census counts them. */
  elementCount: number;
  /**
   * The elements whose nearest capability is this one, so a capability nested in another counts its
   * elements once: the map weighs a cell by 1 + this, and the cells sum to the census.
   */
  ownElementCount: number;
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
  const ownerOf = firstContainers(edges, nodeById);
  const directElements = collectDirectElements(nodes, ownerOf, degrees);
  const ownElements = countByNearestCapability(nodes, ownerOf, nodeById);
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
          docSlug: ownDocumentOf(cap),
          elementCount: elementsByCapability.get(cap.id) ?? 0,
          ownElementCount: ownElements.get(cap.id) ?? 0,
          elements: directElements.get(cap.id) ?? [],
        })),
        looseElements: directElements.get(row.id) ?? [],
      };
    });

  composed.sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));
  const maxTotal = composed.reduce((max, row) => Math.max(max, row.total), 0);

  return { domains: composed, maxTotal };
}

function ownDocumentOf(node: KnowledgeGraphNode): string | null {
  return node.hasOwnDocument === false ? null : (node.evidenceIds[0] ?? null);
}

/** Each concept's first container, the parent rule `computeDomainCensusRows` uses. O(edges). */
export function firstContainers(edges: readonly KnowledgeGraphEdge[], nodeById: ReadonlyMap<string, KnowledgeGraphNode>): Map<string, string> {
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

/** Elements counted under the nearest capability above them. O(elements × depth). */
function countByNearestCapability(
  nodes: readonly KnowledgeGraphNode[],
  ownerOf: ReadonlyMap<string, string>,
  nodeById: ReadonlyMap<string, KnowledgeGraphNode>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    if (node.kind !== "element") continue;
    let owner = ownerOf.get(node.id);
    for (let depth = 0; owner !== undefined && depth < MAX_CONTAINMENT_DEPTH; depth += 1) {
      const kind = nodeById.get(owner)?.kind;
      if (kind === "capability") {
        counts.set(owner, (counts.get(owner) ?? 0) + 1);
        break;
      }
      if (kind !== "element") break;
      owner = ownerOf.get(owner);
    }
  }
  return counts;
}

/**
 * Elements keyed by the concept that contains them first, so a name listed under a capability is
 * one the census counted there. O(edges + n log n).
 */
function collectDirectElements(
  nodes: readonly KnowledgeGraphNode[],
  ownerOf: ReadonlyMap<string, string>,
  degrees: ReadonlyMap<string, number>,
): Map<string, DomainElement[]> {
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
    result.set(owner, elements.map((element) => ({ id: element.id, title: element.display ?? element.title, docSlug: ownDocumentOf(element) })));
  }
  return result;
}
