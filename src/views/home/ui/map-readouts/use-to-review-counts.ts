import { useMemo } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useReviewRows, type MapEvidence } from "@/features/vault-ontology";
import { recheckLineCounts, type RecheckLineCounts } from "./recheck-line-counts";

const NO_NODES: readonly KnowledgeGraphNode[] = [];

/** What the toolbar and every legend count as to review, one figure for the whole folder; null while the review queue reads. */
export function useToReviewCounts(nodes: readonly KnowledgeGraphNode[] | null | undefined, evidence: MapEvidence): RecheckLineCounts | null {
  const review = useReviewRows();
  return useMemo(
    () => (review.reading ? null : recheckLineCounts(nodes ?? NO_NODES, review.rows, evidence.stalePaths)),
    [nodes, review, evidence.stalePaths],
  );
}
