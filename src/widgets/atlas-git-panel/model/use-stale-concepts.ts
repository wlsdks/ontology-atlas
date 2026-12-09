import { useMemo } from "react";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useMapEvidenceStates } from "@/features/vault-ontology";

/**
 * The concepts whose code changed after their document, the map's own verdict from the same
 * shared Git walk, for the amber corner on a glyph. Called only by the Git screen, so no other
 * screen pays for the walk.
 */
export function useStaleConcepts(nodes: readonly KnowledgeGraphNode[] | null | undefined): ReadonlySet<string> {
  const evidence = useMapEvidenceStates({ nodes, enabled: true });
  return useMemo(
    () => new Set([...evidence.states].filter(([, state]) => state === "stale").map(([id]) => id)),
    [evidence.states],
  );
}
