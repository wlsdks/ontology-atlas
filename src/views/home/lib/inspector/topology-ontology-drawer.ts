import {
  classifyRelationQuality,
  isContainmentRelation,
  resolveNodeDocument,
  type KnowledgeGraphEdge,
  type KnowledgeGraphNode,
  type RelationQualityBreakdown,
} from "@/entities/knowledge-graph";
import { compareText } from "@/shared/lib/locale-text/text-order";

export interface TopologyOntologyDrawerRelation {
  edge: KnowledgeGraphEdge;
  other: KnowledgeGraphNode | null;
  direction: "incoming" | "outgoing";
  provenance: TopologyRelationProvenance;
}

export type TopologyRelationProvenance =
  | "source_backed"
  | "authored"
  | "needs_review";

export interface TopologyOntologyDrawerModel {
  sourceSlug: string | null;
  /**
   * Set only when `sourceSlug` is this node's own `.md`; a relation-named node's `sourceSlug` is
   * another document.
   */
  ownDocumentSlug: string | null;
  mentionedInSlug: string | null;
  ownerDomain: { id: string; title: string } | null;
  incomingCount: number;
  outgoingCount: number;
  relationCounts: Array<{ type: string; count: number }>;
  provenanceCounts: Array<{ provenance: TopologyRelationProvenance; count: number }>;
  relationQuality: RelationQualityBreakdown;
  previewRelations: TopologyOntologyDrawerRelation[];
}

export function buildTopologyOntologyDrawerModel(
  node: KnowledgeGraphNode,
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  previewLimit = 5,
): TopologyOntologyDrawerModel {
  const nodeById = new Map(nodes.map((candidate) => [candidate.id, candidate]));
  const incoming = edges.filter((edge) => edge.to === node.id);
  const outgoing = edges.filter((edge) => edge.from === node.id);
  const relationTypeCounts = new Map<string, number>();
  const provenanceCounts = new Map<TopologyRelationProvenance, number>();
  const relationQuality: RelationQualityBreakdown = {
    strong: 0,
    supported: 0,
    weak: 0,
    review: 0,
  };

  for (const edge of [...incoming, ...outgoing]) {
    relationTypeCounts.set(edge.type, (relationTypeCounts.get(edge.type) ?? 0) + 1);
    const provenance = classifyTopologyRelationProvenance(edge);
    provenanceCounts.set(provenance, (provenanceCounts.get(provenance) ?? 0) + 1);
    relationQuality[classifyRelationQuality(edge)] += 1;
  }

  const previewRelations: TopologyOntologyDrawerRelation[] = [
    ...outgoing.map((edge) => ({
      edge,
      other: nodeById.get(edge.to) ?? null,
      direction: "outgoing" as const,
      provenance: classifyTopologyRelationProvenance(edge),
    })),
    ...incoming.map((edge) => ({
      edge,
      other: nodeById.get(edge.from) ?? null,
      direction: "incoming" as const,
      provenance: classifyTopologyRelationProvenance(edge),
    })),
  ].slice(0, Math.max(0, previewLimit));

  // The domain that contains it, the first by id when several do, as the map draws it: another
  // domain's dependency on it names no owner. Domain and project nodes report null.
  let owner: KnowledgeGraphNode | null = null;
  if (node.kind !== "domain" && node.kind !== "project") {
    for (const edge of incoming) {
      if (!isContainmentRelation(edge.type)) continue;
      const container = nodeById.get(edge.from);
      if (container?.kind === "domain" && (!owner || container.id < owner.id)) owner = container;
    }
  }
  const ownerDomain = owner && { id: owner.id, title: owner.display ?? owner.title };

  const document = resolveNodeDocument(node);

  return {
    sourceSlug: node.evidenceIds[0] ?? null,
    ownDocumentSlug: document.ownSlug,
    mentionedInSlug: document.mentionedInSlug,
    ownerDomain,
    incomingCount: incoming.length,
    outgoingCount: outgoing.length,
    relationCounts: Array.from(relationTypeCounts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || compareText(a.type, b.type)),
    provenanceCounts: Array.from(provenanceCounts.entries())
      .map(([provenance, count]) => ({ provenance, count }))
      .sort(
        (a, b) =>
          provenanceRank(a.provenance) - provenanceRank(b.provenance) ||
          b.count - a.count,
      ),
    relationQuality,
    previewRelations,
  };
}

export function classifyTopologyRelationProvenance(
  edge: Pick<KnowledgeGraphEdge, "evidenceIds" | "lastApprovedBy">,
): TopologyRelationProvenance {
  if (edge.evidenceIds.length > 0) return "source_backed";
  if (edge.lastApprovedBy.trim().length > 0) return "authored";
  return "needs_review";
}

function provenanceRank(provenance: TopologyRelationProvenance): number {
  if (provenance === "source_backed") return 0;
  if (provenance === "authored") return 1;
  return 2;
}
