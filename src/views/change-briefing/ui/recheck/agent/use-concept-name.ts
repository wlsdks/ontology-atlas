import { useMemo } from 'react';
import { useLocale } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';

/** What a concept is called on screen, by its slug. */
export function useConceptName(): (slug: string) => string {
  const { manifest } = useLocalVaultState('manifest');
  const locale = useLocale();
  const docs = useMemo(() => new Map((manifest?.docs ?? []).map((doc) => [doc.slug, doc])), [manifest]);
  return (slug) => {
    const doc = docs.get(slug);
    return doc ? resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) : slug;
  };
}
