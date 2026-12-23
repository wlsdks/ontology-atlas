import { useMemo } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import type { MapEvidence } from "./use-map-evidence-states";
import { useReviewRows } from "./use-review-rows";

const NO_NODES: readonly KnowledgeGraphNode[] = [];

export interface ToReviewCounts {
  /** Distinct concepts (or documents without one) due: a concept raised and stale counts once. */
  total: number;
  changed: number;
  raised: number;
  /** Each of them by concept id, or `doc:<slug>` for a document without a concept: what the map marks. */
  due: ReadonlySet<string>;
}

/** The counts Changes groups by, from the same review queue and Git walk, O(nodes + rows). */
export function toReviewCounts(
  nodes: readonly Pick<KnowledgeGraphNode, "id" | "evidenceIds" | "hasOwnDocument">[],
  reviewRows: readonly ReviewQueueRow[],
  stalePaths: ReadonlyMap<string, unknown>,
): ToReviewCounts {
  const nodeIdBySlug = new Map<string, string>();
  for (const node of nodes) {
    const slug = node.evidenceIds[0];
    if (slug && node.hasOwnDocument !== false && !nodeIdBySlug.has(slug)) nodeIdBySlug.set(slug, node.id);
  }
  const due = new Set<string>(stalePaths.keys());
  let changed = 0;
  let raised = 0;
  for (const row of reviewRows) {
    if (row.reason === "raised") raised += 1;
    if (row.reason === "changed-since-review") changed += 1;
    due.add(nodeIdBySlug.get(row.slug) ?? `doc:${row.slug}`);
  }
  return { total: due.size, changed, raised, due };
}

/** What the map, its legends and Documents count as to review, one figure for the whole folder; null while the review queue reads. */
export function useToReviewCounts(nodes: readonly KnowledgeGraphNode[] | null | undefined, evidence: MapEvidence): ToReviewCounts | null {
  const review = useReviewRows();
  return useMemo(
    () => (review.reading ? null : toReviewCounts(nodes ?? NO_NODES, review.rows, evidence.stalePaths)),
    [nodes, review, evidence.stalePaths],
  );
}
