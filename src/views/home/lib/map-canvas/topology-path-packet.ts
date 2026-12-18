import { formatQueryOntologyCall } from "@/shared/lib/ontology-graph/ontology-query-call";
import {
  topologyMeaningEditorNodeAddress,
  topologyReturnAddress,
  resolveOntologyBuilderNodeSlugFromGraphId,
} from "@/entities/knowledge-graph";
import { textOfAddress, type AppAddress } from "@/shared/lib/navigation/app-address";

export function formatTopologyPathMcpCheck(from: string, to: string): string {
  return formatQueryOntologyCall({
    operation: "path",
    from,
    to,
    maxHops: 5,
  });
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
