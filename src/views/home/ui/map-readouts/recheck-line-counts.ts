import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";

export interface RecheckLineCounts {
  /** Distinct concepts (or documents without one) due: a concept raised and stale counts once. */
  total: number;
  changed: number;
  raised: number;
}

export type RecheckLineState =
  | { kind: "due"; counts: RecheckLineCounts }
  | { kind: "unmeasured" }
  | { kind: "hidden" };

/** Evidence a connected code folder would compare; `reading` waits and `app-only` has no Git. */
const UNMEASURED: ReadonlySet<MapEvidenceAvailability> = new Set(["no-paths", "unreadable"]);

/** The counts Changes groups by, from the same review queue and Git walk, O(nodes + rows). */
export function recheckLineCounts(
  nodes: readonly Pick<KnowledgeGraphNode, "id" | "evidenceIds" | "hasOwnDocument">[],
  reviewRows: readonly ReviewQueueRow[],
  stalePaths: ReadonlyMap<string, unknown>,
): RecheckLineCounts {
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
  return { total: due.size, changed, raised };
}

/** Due items win the line; with none, unmeasured evidence asks for the code folder; otherwise the map is calm. */
export function recheckLineState(counts: RecheckLineCounts | null, availability: MapEvidenceAvailability): RecheckLineState {
  if (counts && counts.total > 0) return { kind: "due", counts };
  if (UNMEASURED.has(availability)) return { kind: "unmeasured" };
  return { kind: "hidden" };
}
