import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import type { ConceptDomains, DomainEntry } from './concept-domains';

/** One domain's Not checked yet lines in reading order; `domain` is `null` for the concepts no domain holds. */
export interface UnreadDomain {
  domain: DomainEntry | null;
  rows: RecordedUnknown[];
}

/**
 * The Not checked yet lines by domain, the domain with most lines first, equal ones in the map's
 * order, and the concepts no domain holds last. The menu and the list both read in this order.
 * O(r + d log d) for r rows and d domains.
 */
export function unreadDomains(rows: readonly RecordedUnknown[], domains: ConceptDomains): UnreadDomain[] {
  const byDomain = new Map<DomainEntry | null, RecordedUnknown[]>();
  for (const row of rows) {
    if (row.state !== 'unread') continue;
    const domain = domains.domainOf.get(row.slug) ?? null;
    const held = byDomain.get(domain);
    if (held) held.push(row);
    else byDomain.set(domain, [row]);
  }
  const named = domains.order
    .flatMap((domain) => {
      const held = byDomain.get(domain);
      return held ? [{ domain, rows: held }] : [];
    })
    .sort((left, right) => right.rows.length - left.rows.length);
  const none = byDomain.get(null);
  return none ? [...named, { domain: null, rows: none }] : named;
}
