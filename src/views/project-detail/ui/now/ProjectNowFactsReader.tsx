import type { ReactNode } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import {
  useAdaptiveRecentChanges,
  useMapEvidenceStates,
  useReviewRows,
  useVaultConceptGaps,
  useVaultDocDates,
  type MapEvidence,
  type ReviewRows,
} from "@/features/vault-ontology";

export interface ProjectNowFacts {
  evidence: MapEvidence;
  recentChanges: ReturnType<typeof useAdaptiveRecentChanges>;
  review: ReviewRows;
  conceptGaps: ReturnType<typeof useVaultConceptGaps>;
  docDates: ReturnType<typeof useVaultDocDates>;
}

/**
 * Reads what the band and the composition marks need: the Git walk, the recent window, the review
 * queue and the definition gaps. Mounted only under a found project, so a loading, missing or
 * invalid page walks and reads nothing.
 */
export function ProjectNowFactsReader({
  nodes,
  children,
}: {
  nodes: readonly KnowledgeGraphNode[] | undefined;
  children: (facts: ProjectNowFacts) => ReactNode;
}) {
  // The map's own walk and window, so the page and the map name the same states and days.
  const evidence = useMapEvidenceStates({ nodes, enabled: true });
  const recentChanges = useAdaptiveRecentChanges();
  const review = useReviewRows();
  const conceptGaps = useVaultConceptGaps();
  const docDates = useVaultDocDates();
  return children({ evidence, recentChanges, review, conceptGaps, docDates });
}
