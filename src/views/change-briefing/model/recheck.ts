import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { AreaBehindRow, MapCheckRecheck, NamesGoneRow } from '@/features/library-rounds';
import type { CodeSource } from '@/shared/lib/open-vault/evidence-protocol';
import type { ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';
import { nameOrder } from '@/shared/lib/locale-text/text-order';

/**
 * A person's open decision first, then drift a person confirmed, then code drift, then approvals that
 * could not be read, then the two groups only the nightly map check finds.
 */
export const RECHECK_REASONS = ['raised', 'changed-since-review', 'stale', 'unverifiable', 'names-gone', 'area-behind'] as const;
export type RecheckReason = (typeof RECHECK_REASONS)[number];

/** The reasons only the last finished map check lists. */
export const MAP_CHECK_REASONS: ReadonlySet<RecheckReason> = new Set(['names-gone', 'area-behind']);

export interface RecheckRow {
  reason: RecheckReason;
  /** The concept on the map; null when the reviewed document draws no concept. */
  nodeId: string | null;
  /** The document the recheck is settled in; null for a concept without its own document. */
  docSlug: string | null;
  name: string;
  /** The concept's definition, as its document gives it. */
  summary?: string;
  note?: string;
  reviewedBy?: string;
  /** The cited file whose change made the concept stale: the one that moved last. */
  path?: string;
  pathGone?: boolean;
  /** The connected code folder `path` is in; `null` for the repository around the map. */
  source?: string | null;
  /** The commit that moved `path`; null when Git named none. The row is grouped under it, or under `behind`. */
  commit?: string | null;
  /** When `path` last changed. */
  changedAt?: string | null;
  /** The newest change of its code that is not a tidy-up, with a file it touched, when later ones are. The row is told by it; a mark still covers the row as it was listed. */
  behind?: { commit: string; path: string; changedAt: string };
  /** The day a person's standing review of the document was made, when it came after `path` moved or was deleted. */
  checkedOn?: string;
  /** Files its text names that are gone. */
  goneFiles?: NamesGoneRow['files'];
  /** How long after its description its list of concepts changed; `null` when Git does not say. */
  daysBehind?: AreaBehindRow['daysBehind'];
  /** The last map check found this and the one before it did not. */
  isNew?: boolean;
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
  stalePaths: ReadonlyMap<string, { path: string; gone: boolean; commit?: string | null; changedAt?: string | null; source?: Pick<CodeSource, 'root' | 'connected'> }>;
  /** The day of each standing review: confirmed, and the document unchanged since. */
  reviewedOn?: ReadonlyMap<string, string>;
  /** By document whose review was written in this run of the app: when the code it answered had last moved. */
  reviewedNow?: ReadonlyMap<string, string | null>;
  /** What the last finished map check found; null where no check belongs, as in the example folder. */
  mapCheck?: MapCheckRecheck | null;
  locale: string;
}

/** A day as `reviewed_at` writes it, in the reader's own time zone. */
const localDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');

/**
 * The day `docSlug` was checked, or null when that review came before its code moved. A review holds
 * only its day: on the day of the move, a deleted file counts as seen and a changed one does not,
 * unless the review was written here and the code has not moved again.
 */
function checkedAfter(input: RecheckInput, docSlug: string | null, stale: { gone: boolean; changedAt?: string | null }): string | null {
  const day = docSlug === null ? undefined : input.reviewedOn?.get(docSlug);
  if (day === undefined || docSlug === null) return null;
  if (!stale.changedAt || input.reviewedNow?.get(docSlug) === stale.changedAt) return day;
  const moved = localDay(stale.changedAt);
  return day > moved || (stale.gone && day === moved) ? day : null;
}

const newFirst = (a: { isNew?: boolean }, b: { isNew?: boolean }) => Number(b.isNew ?? false) - Number(a.isNew ?? false);
const nameOf = (node: KnowledgeGraphNode) => node.display ?? node.title;

/** The folder's whole recheck list, O(n log n) over nodes, rows and findings; each group new ones first, then by name. */
export function buildRecheck(input: RecheckInput): Recheck {
  const nodeBySlug = new Map<string, KnowledgeGraphNode>();
  for (const node of input.nodes) {
    const slug = node.evidenceIds[0];
    if (slug && node.hasOwnDocument !== false && !nodeBySlug.has(slug)) nodeBySlug.set(slug, node);
  }
  const check = input.mapCheck?.state === 'ready' ? input.mapCheck : null;
  const byReason = new Map<RecheckReason, RecheckRow[]>(RECHECK_REASONS.map((reason) => [reason, []]));
  for (const review of input.reviewRows) {
    const node = nodeBySlug.get(review.slug);
    byReason.get(review.reason)!.push({
      reason: review.reason,
      nodeId: node?.id ?? null,
      docSlug: review.slug,
      name: node ? nameOf(node) : review.title,
      ...(node?.summary ? { summary: node.summary } : {}),
      ...(review.note ? { note: review.note } : {}),
      ...(review.reviewedBy ? { reviewedBy: review.reviewedBy } : {}),
    });
  }
  for (const node of input.nodes) {
    const stale = input.stalePaths.get(node.id);
    if (!stale) continue;
    const docSlug = node.hasOwnDocument === false ? null : (node.evidenceIds[0] ?? null);
    const checkedOn = checkedAfter(input, docSlug, stale);
    byReason.get('stale')!.push({
      reason: 'stale',
      nodeId: node.id,
      docSlug,
      name: nameOf(node),
      ...(node.summary ? { summary: node.summary } : {}),
      path: stale.path,
      pathGone: stale.gone,
      source: stale.source?.connected ? stale.source.root : null,
      commit: stale.commit ?? null,
      changedAt: stale.changedAt ?? null,
      ...(checkedOn !== null ? { checkedOn } : {}),
      ...(docSlug !== null && check?.newlyStale.has(docSlug) ? { isNew: true } : {}),
    });
  }
  /** A concept removed since the check has no document left to recheck, so its finding draws no row. */
  const addFound = (reason: RecheckReason, conceptId: string, found: Pick<RecheckRow, 'goneFiles' | 'daysBehind' | 'isNew'>) => {
    const node = nodeBySlug.get(conceptId);
    if (node) byReason.get(reason)!.push({ reason, nodeId: node.id, docSlug: conceptId, name: nameOf(node), ...found });
  };
  for (const row of check?.namesGone ?? []) addFound('names-gone', row.conceptId, { goneFiles: [...row.files].sort(newFirst), isNew: row.isNew });
  for (const row of check?.areaBehind ?? []) addFound('area-behind', row.conceptId, { daysBehind: row.daysBehind, isNew: row.isNew });
  const byName = nameOrder(input.locale);
  const groups: RecheckGroup[] = [];
  const seen = new Set<string>();
  for (const reason of RECHECK_REASONS) {
    const rows = byReason.get(reason)!.sort((a, b) => newFirst(a, b) || byName(a.name, b.name));
    for (const row of rows) seen.add(row.nodeId ?? `doc:${row.docSlug}`);
    if (rows.length > 0) groups.push({ reason, rows });
  }
  return { groups, total: seen.size };
}
