import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import type { ConceptDomains } from './concept-domains';

/** One concept's Not read yet lines in reading order: a cluster of dots. */
export interface FieldCluster {
  slug: string;
  rows: RecordedUnknown[];
}

/** One domain's row of clusters; `domain` is `null` for the concepts no domain holds. */
export interface FieldRow {
  domain: string | null;
  lines: number;
  clusters: FieldCluster[];
}

/**
 * The Not read yet lines as the field draws them: one row per domain in the folder's domain order,
 * the concepts no domain holds last, and within a row each concept's lines together, concepts in
 * the order their first line is read. A domain with no such line has no row.
 *
 * O(r + d) for r rows and d domains: one pass groups the rows by domain and concept in maps, one
 * pass over the domain order emits them.
 */
export function unknownsField(rows: readonly RecordedUnknown[], domains: ConceptDomains): FieldRow[] {
  const byDomain = new Map<string | null, Map<string, FieldCluster>>();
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
    else clusters.set(row.slug, { slug: row.slug, rows: [row] });
  }
  const field: FieldRow[] = [];
  for (const domain of [...domains.order, null]) {
    const clusters = byDomain.get(domain);
    if (!clusters) continue;
    const list = [...clusters.values()];
    field.push({ domain, lines: list.reduce((sum, cluster) => sum + cluster.rows.length, 0), clusters: list });
  }
  return field;
}
