import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import { useFolderAnswerState } from "@/features/vault-ontology";
import { copyText } from "@/shared/lib/clipboard/copy-text";
import { COPY_FEEDBACK_RESET_MS } from "@/shared/lib/clipboard/use-copy-feedback";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { pathInOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-graph";
import { resolveContainsParents, type OntologyMapEdge, type OntologyMapNode } from "@/widgets/ontology-map";
import { useCallback, useEffect, useMemo, useState } from "react";
import { resolveTopologyNodeTitle } from "../../lib/map-canvas/resolve-topology-node-title";
import { formatTopologyPathAgentPacket } from "../../lib/map-canvas/topology-path-packet";
import { canCopyTopologyPathPacket, resolveTopologyPathChipState } from "../../lib/map-canvas/topology-path-chip-state";
import { deriveDeeplinkAncestorExpansion } from "../route-state/url-state";
import { holdFor } from "@/shared/lib/scheduling/delays";

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** The concept `rootId` and everything it holds. */
export function idsInside(rootId: string, mapNodes: readonly OntologyMapNode[], mapEdges: readonly OntologyMapEdge[]): ReadonlySet<string> {
  const parentOf = resolveContainsParents(mapEdges);
  return new Set(mapNodes.flatMap(({ id }) => (id === rootId || deriveDeeplinkAncestorExpansion(id, parentOf, []).includes(rootId) ? [id] : [])));
}

export function useTopologyPathLens({
  sourceSlug,
  targetSlug,
  projectBySlug,
  ontologyNodes,
  mapNodes,
  mapEdges,
  expandedParentSet,
  realmRootId,
  locale,
  t,
}: {
  sourceSlug: string | null;
  targetSlug: string | null;
  projectBySlug: ReadonlyMap<string, Project>;
  ontologyNodes: readonly KnowledgeGraphNode[] | null | undefined;
  mapNodes: readonly OntologyMapNode[];
  mapEdges: readonly OntologyMapEdge[];
  expandedParentSet: ReadonlySet<string>;
  /** The concept whose inside alone is shown. */
  realmRootId: string | null;
  locale: string;
  t: Translate;
}) {
  const sourceTitle = useMemo(
    () => resolveTopologyNodeTitle({ slug: sourceSlug, projectBySlug, ontologyNodes, locale }),
    [sourceSlug, projectBySlug, ontologyNodes, locale],
  );
  const targetTitle = useMemo(
    () => resolveTopologyNodeTitle({ slug: targetSlug, projectBySlug, ontologyNodes, locale }),
    [targetSlug, projectBySlug, ontologyNodes, locale],
  );
  const pair = sourceSlug && targetSlug ? `path ${sourceSlug} ${targetSlug}` : null;
  const ask = useCallback(
    async (at: OpenVaultIdentity) => ({ pair, way: await pathInOpenVault(at, sourceSlug ?? "", targetSlug ?? "") }),
    [pair, sourceSlug, targetSlug],
  );
  // The map keeps one pair's way lit until the next pair's is known, so it never goes dark between
  // them; the chip says nothing of a pair before its own answer.
  const { value: answer } = useFolderAnswerState(pair === null ? null : "path", ask, pair);
  const way = answer?.way ?? null;
  const hopCount = answer?.pair === pair ? (way?.relations.length ?? null) : undefined;
  const nodeIds = useMemo(() => (way ? new Set(way.concepts) : null), [way]);
  const edgeIds = useMemo(() => (way ? new Set(way.relations) : null), [way]);
  const realmNodeIds = useMemo(() => (realmRootId === null ? null : idsInside(realmRootId, mapNodes, mapEdges)), [realmRootId, mapNodes, mapEdges]);
  const allExpandedParentIds = useMemo(
    () => new Set(mapEdges.filter((edge) => edge.kind === "contains").map((edge) => edge.source)),
    [mapEdges],
  );
  const expandedParents = useMemo(() => {
    if (!nodeIds || mapEdges.length === 0) return null;
    const parentOf = resolveContainsParents(mapEdges);
    const merged = new Set(expandedParentSet);
    for (const id of nodeIds) {
      for (const ancestor of deriveDeeplinkAncestorExpansion(id, parentOf, [])) merged.add(ancestor);
    }
    return merged;
  }, [nodeIds, mapEdges, expandedParentSet]);
  const chipState = useMemo(
    () => resolveTopologyPathChipState({ sourceSlug, targetSlug, sourceTitle, targetTitle, hopCount }),
    [sourceSlug, targetSlug, sourceTitle, targetTitle, hopCount],
  );
  const chipLabel = useMemo(() => {
    if (!chipState) return null;
    switch (chipState.kind) {
      case "missing-endpoints":
        return t("analysis.pathChipMissingEndpoints", { slugs: chipState.missing.join(" · ") });
      case "awaiting-target":
        return t("analysis.pathChipUnresolved", { source: chipState.sourceTitle });
      case "unanswered":
      case "no-path":
      case "resolved":
        return t("analysis.pathChipEndpoints", { source: chipState.sourceTitle, target: chipState.targetTitle });
    }
  }, [chipState, t]);
  // Drawn apart from the endpoints so truncation never cuts "no path", the one fact the chip adds.
  const chipOutcome = useMemo(() => {
    if (chipState?.kind === "no-path") return t("analysis.pathChipNoPath");
    if (chipState?.kind === "resolved") return t("analysis.pathChipResolved", { hops: chipState.hops });
    return null;
  }, [chipState, t]);
  const [packetCopied, setPacketCopied] = useState(false);
  useEffect(() => {
    if (!packetCopied) return;
    const timer = holdFor(() => setPacketCopied(false), COPY_FEEDBACK_RESET_MS);
    return () => timer();
  }, [packetCopied]);
  const copyPacket = useCallback(async () => {
    if (!canCopyTopologyPathPacket(chipState)) return;
    if (!sourceSlug || !targetSlug || !sourceTitle || !targetTitle) return;
    const ok = await copyText(formatTopologyPathAgentPacket({
      sourceSlug,
      targetSlug,
      sourceTitle,
      targetTitle,
      hopCount: hopCount ?? null,
      locale,
      labels: {
        title: t("analysis.pathChipPacketTitle"), source: t("analysis.pathChipPacketSource"),
        target: t("analysis.pathChipPacketTarget"), hops: t("analysis.pathChipPacketHops"),
        hopsUnknown: t("analysis.pathChipPacketHopsUnknown"),
        sourceOntologyUrl: t("analysis.pathChipPacketSourceOntologyUrl"),
        targetOntologyUrl: t("analysis.pathChipPacketTargetOntologyUrl"),
        sourceBuilderUrl: t("analysis.pathChipPacketSourceBuilderUrl"),
        targetBuilderUrl: t("analysis.pathChipPacketTargetBuilderUrl"),
        mcpCheck: t("analysis.pathChipPacketMcpCheck"),
      },
    }));
    if (ok) setPacketCopied(true);
  }, [chipState, sourceSlug, targetSlug, sourceTitle, targetTitle, hopCount, locale, t]);

  return {
    pathSourceTitle: sourceTitle,
    pathTargetTitle: targetTitle,
    pathLensNodeIds: nodeIds,
    pathLensEdgeIds: edgeIds,
    realmNodeIds,
    allExpandedParentIds,
    pathExpandedParents: expandedParents,
    pathChipState: chipState,
    pathChipLabel: chipLabel,
    pathChipOutcome: chipOutcome,
    pathPacketCopied: packetCopied,
    copyPathPacket: copyPacket,
  };
}
