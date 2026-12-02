import type { useTopologyPreferences } from "../use-topology-preferences";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { isContainmentRelation } from "@/entities/knowledge-graph";
import { useMemo } from "react";

interface Options {
  agentDockOpen: boolean;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "relationVocabulary" | "relationRegister">;
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "ontologyInsight">;
}

/** The map names each non-containment relation by edge id while the agent dock is open, else null. */
export function useMapRelationCaptions({ agentDockOpen, topologyPreferences, topologyVaultReadModel }: Options) {
  const { relationVocabulary, relationRegister } = topologyPreferences;
  const { ontologyInsight } = topologyVaultReadModel;
  return useMemo(
    () => agentDockOpen
      ? new Map((ontologyInsight?.edges ?? []).filter((edge) => !isContainmentRelation(edge.type)).map((edge) => [edge.id, relationVocabulary(edge.type, relationRegister)]))
      : null,
    [agentDockOpen, ontologyInsight, relationVocabulary, relationRegister],
  );
}
