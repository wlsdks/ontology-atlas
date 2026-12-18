import type { KnowledgeProjectInsight, useRelationVocabulary } from "@/entities/knowledge-graph";
import { useFolderAnswer } from "@/features/vault-ontology";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { realmOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-tree-facts";
import { useCallback, useMemo } from "react";
import { useLocale } from "use-intl";
import type { ConceptIndexView } from "../../lib/index-panel/concept-index-view";

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** How many relations leaving a realm its ledger lists; the rest are only counted. */
const BOUNDARY_ROWS_SHOWN = 6;

export function useTopologyIndexReadModel({
  insight,
  index,
  resolvedRealmSlug,
  relationVocabulary,
  t,
}: {
  insight: KnowledgeProjectInsight | null;
  index: ConceptIndexView | null;
  resolvedRealmSlug: string | null;
  relationVocabulary: ReturnType<typeof useRelationVocabulary>;
  t: Translate;
}) {
  const locale = useLocale();
  const askRealm = useCallback(
    async (at: OpenVaultIdentity) => {
      const { nodes, edges } = insight!;
      const realm = await realmOfOpenVault(at, locale, { concept: resolvedRealmSlug!, crossings: BOUNDARY_ROWS_SHOWN });
      if (!realm) return { realm, crossings: [] };
      const nameById = new Map(nodes.map((node) => [node.id, node.display ?? node.title] as const));
      const crossings = realm.crossings.map(({ relation, outside, jump }) => {
        const edge = edges[relation]!;
        return {
          edgeId: edge.id,
          fromTitle: nameById.get(edge.from)!,
          toTitle: nameById.get(edge.to)!,
          relationType: edge.type,
          outsideId: nodes[outside]!.id,
          jumpRealmId: nodes[jump]!.id,
        };
      });
      return { realm, crossings };
    },
    [insight, locale, resolvedRealmSlug],
  );
  const answer = useFolderAnswer(insight && resolvedRealmSlug ? `realm ${locale} ${resolvedRealmSlug}` : null, askRealm);
  const realmLedgerModel = useMemo(() => {
    const subtree = index?.rows.find((row) => row.node.id === resolvedRealmSlug);
    if (!subtree || !answer?.realm) return null;
    const { elements, capabilities, depth, boundary } = answer.realm;
    return {
      rootKind: subtree.node.kind,
      rootTitle: subtree.node.display ?? subtree.node.title,
      census: { elementCount: elements, capabilityCount: capabilities, depth },
      subtree,
      boundaryRows: answer.crossings.map(({ relationType, ...crossing }) => ({
        ...crossing,
        relationLabel: relationVocabulary(relationType, "formal"),
      })),
      boundaryTotal: boundary,
    };
  }, [answer, index, resolvedRealmSlug, relationVocabulary]);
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
    realmLedgerModel,
    realmActive: resolvedRealmSlug !== null && realmLedgerModel !== null,
    realmCaption,
  };
}
