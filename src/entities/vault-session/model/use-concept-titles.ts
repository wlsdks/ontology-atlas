import { useMemo } from 'react';
import { useLocale } from 'use-intl';

import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';

import { useLocalVaultState } from './vault-provider/LocalVaultProvider';

/** The titles of the open folder's documents by their slug, in the language of the screen; empty while no folder is open. O(documents), once a change. */
export function useConceptTitles(): ReadonlyMap<string, string> {
  const locale = useLocale();
  const { manifest } = useLocalVaultState('manifest');
  return useMemo(() => new Map(manifest?.docs.map(({ slug, title, frontmatter }) => [slug, resolveLocaleDisplayName(frontmatter, locale, title)])), [manifest, locale]);
}
