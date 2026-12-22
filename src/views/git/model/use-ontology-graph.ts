import { useMemo } from "react";

import { useOntologyInsight } from "@/features/vault-ontology";

/** The open folder's concepts and relations, passed to the reading tab so its tests need no provider. */
export function useOntologyGraph() {
  const { insight } = useOntologyInsight();
  return useMemo(() => (insight ? { nodes: insight.nodes, edges: insight.edges } : null), [insight]);
}
