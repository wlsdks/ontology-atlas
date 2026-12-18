import { useMemo } from 'react';
import { useLocale } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import { useReviewRows } from '@/features/vault-ontology';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import type { ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';

/** The folder's review queue as this reader scopes it, each title in the reader's language. */
export function useReviewQueue(docs: readonly VaultDoc[]): ReviewQueueRow[] {
  const locale = useLocale();
  const { rows } = useReviewRows();
  return useMemo(() => {
    if (rows.length === 0) return [];
    const bySlug = new Map(docs.map((doc) => [doc.slug, doc]));
    return rows.flatMap((row) => {
      const doc = bySlug.get(row.slug);
      return doc ? [{ ...row, title: resolveLocaleDisplayName(doc.frontmatter, locale, row.title) }] : [];
    });
  }, [rows, docs, locale]);
}
