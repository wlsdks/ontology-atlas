import {
  buildOntologyTree,
  computeCanonicalCensus,
  computeDomainCensusRows,
  domainCensusById,
  type KnowledgeProjectInsight,
  type useRelationVocabulary,
} from "@/entities/knowledge-graph";
import { useMemo } from "react";
import {
  collectRealmMemberIds,
  computeRealmBoundary,
  computeRealmCensus,
  findRealmSubtree,
} from "../../lib/index-panel/realm-ledger";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export function useTopologyIndexReadModel({
  insight,
  resolvedRealmSlug,
  relationVocabulary,
  t,
}: {
  insight: KnowledgeProjectInsight | null;
  resolvedRealmSlug: string | null;
  relationVocabulary: ReturnType<typeof useRelationVocabulary>;
  t: Translate;
}) {
  const canonicalCensus = computeCanonicalCensus(insight?.nodes ?? [], insight?.edges ?? []);
  const indexTreeResult = useMemo(
    () => (insight ? buildOntologyTree(insight.nodes, insight.edges) : null),
    [insight],
  );
  const indexDomainCount = useMemo(
    () => insight?.nodes.filter((node) => node.kind === "domain").length ?? 0,
    [insight],
  );

  // Includes projects so the INDEX badge and map node share one transitive count.
  const indexDomainCensus = useMemo(
    () =>
      insight
        ? domainCensusById(
          computeDomainCensusRows(insight.nodes, insight.edges, ["domain", "project"]),
        )
        : null,
    [insight],
  );

  const realmNodeById = useMemo(
    () => new Map((insight?.nodes ?? []).map((node) => [node.id, node] as const)),
    [insight],
  );
  const realmLedgerModel = useMemo(() => {
    if (!resolvedRealmSlug || !indexTreeResult || !insight) return null;
    const subtree = findRealmSubtree(indexTreeResult.roots, resolvedRealmSlug);
    if (!subtree) return null;
    const census = computeRealmCensus(subtree);
    const boundary = computeRealmBoundary({
      edges: insight.edges,
      memberIds: collectRealmMemberIds(subtree),
      nodeById: realmNodeById,
    });
    return {
      rootKind: subtree.node.kind,
      rootTitle: subtree.node.display ?? subtree.node.title,
      census,
      subtree,
      boundaryRows: boundary.crossings.slice(0, 6).map((crossing) => ({
        edgeId: crossing.edgeId,
        fromTitle: crossing.fromTitle,
        toTitle: crossing.toTitle,
        relationLabel: relationVocabulary(crossing.relationType, "formal"),
        outsideId: crossing.outsideId,
        jumpRealmId: crossing.jumpRealmId,
      })),
      boundaryTotal: boundary.total,
    };
  }, [resolvedRealmSlug, indexTreeResult, insight, realmNodeById, relationVocabulary]);
  const realmCaption = useMemo(() => {
    if (!realmLedgerModel) return null;
    const { census, rootTitle } = realmLedgerModel;
    const parts: string[] = [];
    // Caption and ledger share this census and these unit keys.
    if (census.elementCount > 0) parts.push(`${t("index.elementsShort")} ${census.elementCount}`);
    if (census.capabilityCount > 0) parts.push(`${t("index.capabilitiesShort")} ${census.capabilityCount}`);
    return parts.length > 0 ? `${rootTitle} · ${parts.join(" · ")}` : rootTitle;
  }, [realmLedgerModel, t]);

  return {
    topologyTotalNodes: canonicalCensus.conceptCount,
    topologyTotalRelations: canonicalCensus.relationCount,
    indexTreeResult,
    indexDomainCount,
    indexDomainCensus,
    realmLedgerModel,
    realmActive: resolvedRealmSlug !== null && realmLedgerModel !== null,
    realmCaption,
  };
}
