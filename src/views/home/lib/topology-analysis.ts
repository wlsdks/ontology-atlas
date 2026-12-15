import { formatQueryOntologyCall } from "@/shared/lib/ontology-graph/ontology-query-call";
import {
  topologyMeaningEditorNodeAddress,
  topologyReturnAddress,
  resolveOntologyBuilderNodeSlugFromGraphId,
  classifyRelationQuality,
  type KnowledgeGraphEdge,
  type KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import { textOfAddress, type AppAddress } from "@/shared/lib/navigation/app-address";

export interface TopologyRelationQualityBreakdown {
  strong: number;
  supported: number;
  weak: number;
  review: number;
}

export type TopologyRelationQuality = keyof TopologyRelationQualityBreakdown;

export function classifyTopologyRelationQuality(
  edge: Pick<KnowledgeGraphEdge, "type" | "evidenceIds" | "lastApprovedBy">,
): keyof TopologyRelationQualityBreakdown {
  return classifyRelationQuality(edge);
}

export function formatTopologyPathMcpCheck(from: string, to: string): string {
  return formatQueryOntologyCall({
    operation: "path",
    from,
    to,
    maxHops: 5,
  });
}

interface TopologyPathStep {
  edgeId: string;
  relationType: string;
  authoredFrom: string;
  authoredTo: string;
  from: string;
  to: string;
  reversed: boolean;
}

export interface TopologyShortestPath {
  hops: number;
  nodeIds: string[];
  edgeIds: string[];
  steps: TopologyPathStep[];
}

interface PathCandidate {
  next: string;
  edge: KnowledgeGraphEdge;
  reversed: boolean;
}

const compareCodeUnits = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Shortest path over visible nodes, walking relations in either direction but keeping their
 * declared direction. BFS over an adjacency map, O(V + E log E) with sorted neighbours: ties break
 * by next node, relation type and edge id so the output is deterministic. `nodes` needs
 * only `{id}`, so callers exclude hidden reader nodes.
 */
export function computeTopologyShortestPath(
  sourceId: string,
  targetId: string,
  nodes: readonly Pick<KnowledgeGraphNode, "id">[],
  edges: readonly KnowledgeGraphEdge[],
): TopologyShortestPath | null {
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (!nodeIds.has(sourceId) || !nodeIds.has(targetId)) return null;
  if (sourceId === targetId) {
    return { hops: 0, nodeIds: [sourceId], edgeIds: [], steps: [] };
  }

  const adjacent = new Map<string, PathCandidate[]>();
  const add = (id: string, candidate: PathCandidate) => {
    const list = adjacent.get(id) ?? [];
    list.push(candidate);
    adjacent.set(id, list);
  };
  for (const edge of edges) {
    if (
      edge.from === edge.to ||
      !nodeIds.has(edge.from) ||
      !nodeIds.has(edge.to)
    ) {
      continue;
    }
    add(edge.from, { next: edge.to, edge, reversed: false });
    add(edge.to, { next: edge.from, edge, reversed: true });
  }
  for (const candidates of adjacent.values()) {
    candidates.sort(
      (left, right) =>
        compareCodeUnits(left.next, right.next) ||
        compareCodeUnits(left.edge.type, right.edge.type) ||
        compareCodeUnits(left.edge.id, right.edge.id),
    );
  }

  const queue = [sourceId];
  const visited = new Set([sourceId]);
  const previous = new Map<string, { nodeId: string; candidate: PathCandidate }>();
  let head = 0;
  while (head < queue.length && !visited.has(targetId)) {
    const current = queue[head++] as string;
    for (const candidate of adjacent.get(current) ?? []) {
      if (visited.has(candidate.next)) continue;
      visited.add(candidate.next);
      previous.set(candidate.next, { nodeId: current, candidate });
      queue.push(candidate.next);
      if (candidate.next === targetId) break;
    }
  }
  if (!visited.has(targetId)) return null;

  const reversedNodes = [targetId];
  const reversedSteps: TopologyPathStep[] = [];
  let cursor = targetId;
  while (cursor !== sourceId) {
    const row = previous.get(cursor);
    if (!row) return null;
    reversedSteps.push({
      edgeId: row.candidate.edge.id,
      relationType: row.candidate.edge.type,
      authoredFrom: row.candidate.edge.from,
      authoredTo: row.candidate.edge.to,
      from: row.nodeId,
      to: cursor,
      reversed: row.candidate.reversed,
    });
    cursor = row.nodeId;
    reversedNodes.push(cursor);
  }
  const orderedNodes = reversedNodes.reverse();
  const steps = reversedSteps.reverse();
  return {
    hops: steps.length,
    nodeIds: orderedNodes,
    edgeIds: steps.map((step) => step.edgeId),
    steps,
  };
}

export interface TopologyPathAgentPacketLabels {
  title: string;
  source: string;
  target: string;
  hops: string;
  hopsUnknown: string;
  sourceOntologyUrl: string;
  targetOntologyUrl: string;
  sourceBuilderUrl: string;
  targetBuilderUrl: string;
  mcpCheck: string;
}

/**
 * The path chip's single copy button: one `query_ontology` path call; an agent chains `relation_check`
 * or `explain_relation` from its result itself.
 */
export function formatTopologyPathAgentPacket({
  sourceSlug,
  targetSlug,
  sourceTitle,
  targetTitle,
  hopCount,
  locale,
  labels,
}: {
  sourceSlug: string;
  targetSlug: string;
  sourceTitle: string;
  targetTitle: string;
  hopCount: number | null;
  locale?: string;
  labels: TopologyPathAgentPacketLabels;
}): string {
  // The source arrives as a vault slug and the target as a node id; both normalise to the vault
  // slug, so one packet names both ends in one grammar.
  const source = resolveOntologyBuilderNodeSlugFromGraphId(sourceSlug);
  const target = resolveOntologyBuilderNodeSlugFromGraphId(targetSlug);
  const localized = (address: AppAddress | string) => {
    const text = typeof address === "string" ? address : textOfAddress(address);
    return locale ? `/${locale}${text}` : text;
  };
  return [
    `# ${labels.title}`,
    `- ${labels.source}: ${sourceTitle} (${source})`,
    `- ${labels.target}: ${targetTitle} (${target})`,
    `- ${labels.hops}: ${hopCount === null ? labels.hopsUnknown : hopCount}`,
    `- ${labels.sourceOntologyUrl}: ${localized(topologyReturnAddress(source))}`,
    `- ${labels.targetOntologyUrl}: ${localized(topologyReturnAddress(target))}`,
    `- ${labels.sourceBuilderUrl}: ${localized(buildTopologyHealthRepairHref(source))}`,
    `- ${labels.targetBuilderUrl}: ${localized(buildTopologyHealthRepairHref(target))}`,
    `- ${labels.mcpCheck}: ${formatTopologyPathMcpCheck(source, target)}`,
  ].join("\n");
}

/** The repair address as text, the form an agent packet carries. */
export function buildTopologyHealthRepairHref(slug: string): string {
  return textOfAddress(topologyMeaningEditorNodeAddress(slug));
}
