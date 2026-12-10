import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import type { ConceptDomains, DomainEntry } from './concept-domains';

/** Dots one concept draws; past it the cluster counts the rest. */
export const CLUSTER_DOTS = 24;
/** Dots one domain row draws; past it the row counts the lines of the concepts it leaves out. */
export const ROW_DOTS = 160;

/** Past this many concepts on the field, their names under the dots would outweigh the dots: none is named. */
export const NAMED_CLUSTERS_MAX = 24;

/** Whether the field names each concept under its dots; O(domain rows). */
export function namesClusters(field: readonly FieldRow[]): boolean {
  let clusters = 0;
  for (const row of field) clusters += row.clusters.length;
  return clusters <= NAMED_CLUSTERS_MAX;
}

/** One concept's Not read yet lines in reading order: a cluster of dots, the first `shown` drawn. */
export interface FieldCluster {
  slug: string;
  rows: RecordedUnknown[];
  shown: number;
}

/** One domain's row of clusters; `domain` is `null` for the concepts no domain holds. */
export interface FieldRow {
  domain: DomainEntry | null;
  lines: number;
  clusters: FieldCluster[];
  /** Lines of the concepts past the row's budget, drawn as a count. */
  moreLines: number;
}

/**
 * The Not read yet lines as the field draws them: one row per domain in the map's domain order,
 * the concepts no domain holds last, and within a row each concept's lines together, concepts in
 * the order their first line is read. A domain with no such line has no row. Each row draws at
 * most `ROW_DOTS` dots and each cluster `CLUSTER_DOTS`, so a folder of thousands draws a bounded
 * field.
 *
 * O(r + d) for r rows and d domains: one pass groups the rows by domain and concept in maps, one
 * pass over the domain order emits them.
 */
export function unknownsField(rows: readonly RecordedUnknown[], domains: ConceptDomains): FieldRow[] {
  const byDomain = new Map<DomainEntry | null, Map<string, FieldCluster>>();
  for (const row of rows) {
    if (row.state !== 'unread') continue;
    const domain = domains.domainOf.get(row.slug) ?? null;
    let clusters = byDomain.get(domain);
    if (!clusters) {
      clusters = new Map();
      byDomain.set(domain, clusters);
    }
    const cluster = clusters.get(row.slug);
    if (cluster) cluster.rows.push(row);
    else clusters.set(row.slug, { slug: row.slug, rows: [row], shown: 0 });
  }
  const field: FieldRow[] = [];
  for (const domain of [...domains.order, null]) {
    const clusters = byDomain.get(domain);
    if (!clusters) continue;
    let budget = ROW_DOTS;
    let lines = 0;
    let moreLines = 0;
    const drawn: FieldCluster[] = [];
    for (const cluster of clusters.values()) {
      lines += cluster.rows.length;
      if (budget <= 0) {
        moreLines += cluster.rows.length;
        continue;
      }
      cluster.shown = Math.min(cluster.rows.length, CLUSTER_DOTS, budget);
      budget -= cluster.shown;
      drawn.push(cluster);
    }
    field.push({ domain, lines, clusters: drawn, moreLines });
  }
  return field;
}
