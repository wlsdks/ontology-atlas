import type { ReviewQueueRow } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';

/** A person's open decision first, then drift a person confirmed, then code drift, then approvals that could not be read. */
export const RECHECK_REASONS = ['raised', 'changed-since-review', 'stale', 'unverifiable'] as const;
export type RecheckReason = (typeof RECHECK_REASONS)[number];

export interface RecheckRow {
  reason: RecheckReason;
  /** The concept on the map; null when the reviewed document draws no concept. */
  nodeId: string | null;
  /** The document the recheck is settled in; null for a concept without its own document. */
  docSlug: string | null;
  name: string;
  note?: string;
  reviewedBy?: string;
  /** The cited file whose change made the concept stale. */
  path?: string;
  pathGone?: boolean;
}

export interface RecheckGroup {
  reason: RecheckReason;
  rows: RecheckRow[];
}

export interface Recheck {
  /** Non-empty groups in `RECHECK_REASONS` order. */
  groups: RecheckGroup[];
  /** Distinct concepts (or documents without one) across every group: a concept raised and stale counts once. */
  total: number;
}

export interface RecheckInput {
  nodes: readonly KnowledgeGraphNode[];
  reviewRows: readonly ReviewQueueRow[];
  /** Only a measured Git walk passes stale paths; any other availability passes an empty map. */
  stalePaths: ReadonlyMap<string, { path: string; gone: boolean }>;
}

const nameOf = (node: KnowledgeGraphNode) => node.display ?? node.title;

/** The folder's whole recheck list, O(nodes + rows); each group sorted by name. */
export function buildRecheck(input: RecheckInput): Recheck {
  const nodeBySlug = new Map<string, KnowledgeGraphNode>();
  for (const node of input.nodes) {
    const slug = node.evidenceIds[0];
    if (slug && node.hasOwnDocument !== false && !nodeBySlug.has(slug)) nodeBySlug.set(slug, node);
  }
  const byReason = new Map<RecheckReason, RecheckRow[]>(RECHECK_REASONS.map((reason) => [reason, []]));
  for (const review of input.reviewRows) {
    const node = nodeBySlug.get(review.slug);
    byReason.get(review.reason)!.push({
      reason: review.reason,
      nodeId: node?.id ?? null,
      docSlug: review.slug,
      name: node ? nameOf(node) : review.title,
      ...(review.note ? { note: review.note } : {}),
      ...(review.reviewedBy ? { reviewedBy: review.reviewedBy } : {}),
    });
  }
  for (const node of input.nodes) {
    const stale = input.stalePaths.get(node.id);
    if (!stale) continue;
    byReason.get('stale')!.push({
      reason: 'stale',
      nodeId: node.id,
      docSlug: node.hasOwnDocument === false ? null : (node.evidenceIds[0] ?? null),
      name: nameOf(node),
      path: stale.path,
      pathGone: stale.gone,
    });
  }
  const groups: RecheckGroup[] = [];
  const seen = new Set<string>();
  for (const reason of RECHECK_REASONS) {
    const rows = byReason.get(reason)!.sort((a, b) => a.name.localeCompare(b.name));
    for (const row of rows) seen.add(row.nodeId ?? `doc:${row.docSlug}`);
    if (rows.length > 0) groups.push({ reason, rows });
  }
  return { groups, total: seen.size };
}
