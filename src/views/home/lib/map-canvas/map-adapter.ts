import type { DomainCensusRow, KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import {
  classifyRelationQuality,
  isContainmentRelation,
  isMapConcept,
} from "@/entities/knowledge-graph";
import { keepEqualItems } from "@/shared/lib/identity/keep-if-equal";
import type { OntologyMapEdge, OntologyMapNode } from "@/widgets/ontology-map";
import { computeSubtreeWeights } from "./subtree-weights";

type RenderableKind = OntologyMapNode["kind"];

export interface BuildOntologyMapGraphOptions {
  changedSlugs?: ReadonlySet<string>;
  dustySlugs?: ReadonlySet<string>;
  /**
   * What each domain and project holds, as the INDEX counts it. `null`: not counted yet, so no badge
   * shows a number that would change. Absent: a graph no folder holds, sized by its elements.
   */
  census?: ReadonlyMap<string, DomainCensusRow> | null;
}

export interface OntologyMapGraph {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
}

/**
 * `next` in the objects of `previous` wherever they draw the same: the same lists when a save
 * changed nothing drawn, so no map world is built, else the same object for every unchanged
 * concept and relation, so the map finds what changed by pointer. O(concepts + relations).
 */
export function keepOntologyMapGraph(previous: OntologyMapGraph, next: OntologyMapGraph): OntologyMapGraph {
  const nodes = keepEqualItems(previous.nodes, next.nodes, (node) => node.id);
  const edges = keepEqualItems(previous.edges, next.edges, (edge) => edge.id);
  return nodes === previous.nodes && edges === previous.edges ? previous : { nodes, edges };
}

/**
 * Adapts `ontologyInsight` nodes and edges into the `OntologyMap` contract. `x`/`y` are passed as 0
 * and ignored: `topology-world.ts` recomputes the layout from `contains` edges. `isHub` marks
 * exactly one node, the highest fan-in (slug ascending breaks ties), so the map draws one amber
 * hub ring. `ownerKey` is always null (no ownership overlay),
 * and `size` reuses `subtreeWeightBySlug`.
 */
export function buildOntologyMapGraph(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  options: BuildOntologyMapGraphOptions = {},
): OntologyMapGraph {
  const includedNodes = nodes.filter(isMapConcept);
  const includedIds = new Set(includedNodes.map((node) => node.id));
  if (includedNodes.length === 0) return { nodes: [], edges: [] };

  const includedEdges = edges.filter(
    (edge) => includedIds.has(edge.from) && includedIds.has(edge.to) && edge.from !== edge.to,
  );

  const subtreeWeightBySlug = computeSubtreeWeights(nodes, edges);

  const fullDegreeById = new Map<string, number>();
  const incomingById = new Map<string, number>();
  const bump = (map: Map<string, number>, id: string) => map.set(id, (map.get(id) ?? 0) + 1);
  for (const edge of includedEdges) {
    bump(fullDegreeById, edge.from);
    bump(fullDegreeById, edge.to);
    bump(incomingById, edge.to);
  }

  let hubId: string | null = null;
  let hubIncoming = 0;
  for (const node of includedNodes) {
    const incoming = incomingById.get(node.id) ?? 0;
    if (incoming === 0) continue;
    if (
      hubId === null ||
      incoming > hubIncoming ||
      (incoming === hubIncoming && node.id < hubId)
    ) {
      hubId = node.id;
      hubIncoming = incoming;
    }
  }

  const mapNodes: OntologyMapNode[] = includedNodes.map((node) => ({
    id: node.id,
    // The full title with its parenthetical aside draws messy and truncates.
    label: node.display ?? node.title,
    kind: node.kind as RenderableKind,
    size: subtreeWeightBySlug.get(node.id) ?? 0,
    x: 0,
    y: 0,
    isHub: node.id === hubId,
    ownerKey: null,
    recentlyUpdated: options.changedSlugs?.has(node.id) ?? false,
    // Verbatim frontmatter: defaulting authorship here would be a retroactive inference.
    createdBy: node.createdBy,
    stale: options.dustySlugs?.has(node.id) ?? false,
    fullDegree: fullDegreeById.get(node.id) ?? 0,
    descendantCount: options.census !== undefined && (node.kind === "domain" || node.kind === "project")
      ? options.census?.get(node.id)?.total ?? 0
      : subtreeWeightBySlug.get(node.id) ?? 0,
  }));

  const mapEdges: OntologyMapEdge[] = includedEdges.map((edge) => {
    const quality = classifyRelationQuality(edge);
    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      relationType: edge.type,
      relationQuality: quality === "strong" ? "strong" : quality === "weak" ? "weak" : null,
      evidenceCount: edge.evidenceIds.length,
      kind: isContainmentRelation(edge.type) ? "contains" : "depends",
      ...(edge.listedOnly ? { listedOnly: true } : {}),
      declaredBySlug: edge.evidenceIds[0] ?? null,
    };
  });

  return { nodes: mapNodes, edges: mapEdges };
}
