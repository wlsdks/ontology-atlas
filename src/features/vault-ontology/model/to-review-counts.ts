import { useMemo } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import type { MapEvidence } from "./use-map-evidence-states";
import { useReviewRows } from "./use-review-rows";

const NO_NODES: readonly KnowledgeGraphNode[] = [];

/**
 * What waits for review, never as a bare zero: with nothing due, a screen reads either that every
 * concept with cited code was told, or how many could not be. `MapEvidence.availability` says
 * whether code was compared at all.
 */
export type ToReviewCounts =
  | {
      kind: "due";
      /** Distinct concepts (or documents without one) due for any reason but a decision kept for a person, which Needs you asks. */
      total: number;
      changed: number;
      /** Each of them by concept id, or `doc:<slug>` for a document without a concept. */
      due: ReadonlySet<string>;
      /** Concepts whose code could not be compared, so that `total` may be short of them. */
      untold: number;
    }
  | { kind: "untold"; untold: number }
  | { kind: "none" };

const NONE_DUE: ReadonlySet<string> = new Set();

/** What Review lists of `counts`, which is also all a map marks as to review; none while the queue reads. */
export const dueOf = (counts: ToReviewCounts | null): ReadonlySet<string> => (counts?.kind === "due" ? counts.due : NONE_DUE);

/** The counts Changes groups by, from the same review queue and Git walk, O(nodes + rows). */
export function toReviewCounts(
  nodes: readonly Pick<KnowledgeGraphNode, "id" | "evidenceIds" | "hasOwnDocument">[],
  reviewRows: readonly ReviewQueueRow[],
  { stalePaths, untold: { size: untold } }: { stalePaths: ReadonlyMap<string, unknown>; untold: ReadonlyMap<string, unknown> },
): ToReviewCounts {
  const nodeIdBySlug = new Map<string, string>();
  for (const node of nodes) {
    const slug = node.evidenceIds[0];
    if (slug && node.hasOwnDocument !== false && !nodeIdBySlug.has(slug)) nodeIdBySlug.set(slug, node.id);
  }
  const due = new Set<string>(stalePaths.keys());
  let changed = 0;
  for (const row of reviewRows) {
    if (row.reason === "changed-since-review") changed += 1;
    if (row.reason !== "raised") due.add(nodeIdBySlug.get(row.slug) ?? `doc:${row.slug}`);
  }
  if (due.size > 0) return { kind: "due", total: due.size, changed, due, untold };
  return untold > 0 ? { kind: "untold", untold } : { kind: "none" };
}

/** What the map, its legends and Documents count as to review, one figure for the whole folder; null while the review queue reads. */
export function useToReviewCounts(nodes: readonly KnowledgeGraphNode[] | null | undefined, evidence: MapEvidence): ToReviewCounts | null {
  const review = useReviewRows();
  const { stalePaths, untold } = evidence;
  return useMemo(
    () => (review.reading ? null : toReviewCounts(nodes ?? NO_NODES, review.rows, { stalePaths, untold })),
    [nodes, review, stalePaths, untold],
  );
}
