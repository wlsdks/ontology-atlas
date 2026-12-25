import { useMemo } from "react";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useMapEvidenceStates } from "@/features/vault-ontology";

/** `stale`: the code changed after the concept's document. `untold`: the two could not be compared. */
export type ConceptCodeState = "stale" | "untold";

/**
 * What the code says of each concept that is not known to match it, the map's own verdict from the
 * same shared Git walk. Called only by the Git screen, so no other screen pays for the walk.
 */
export function useConceptCodeStates(nodes: readonly KnowledgeGraphNode[] | null | undefined): ReadonlyMap<string, ConceptCodeState> {
  const { stalePaths, untold } = useMapEvidenceStates({ nodes, enabled: true });
  return useMemo(
    () => new Map<string, ConceptCodeState>([...[...untold.keys()].map((id) => [id, "untold"] as const), ...[...stalePaths.keys()].map((id) => [id, "stale"] as const)]),
    [stalePaths, untold],
  );
}
