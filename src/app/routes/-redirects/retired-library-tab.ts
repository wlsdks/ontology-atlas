import { redirect } from '@tanstack/react-router';

import type { AppLocale } from '@/i18n/locales';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';

/**
 * Where a retired Wiki tab now lives: `?tab=rounds` was the check history, now the documents lane of
 * Automations; `?tab=ontology` was the concept documents and `?tab=collections` the saved sets, both
 * now the map's Documents view at `/docs/`. Those two keep every other key and the hash, so an open
 * document stays open. Any other address stays in the Wiki (`null`).
 */
export function retiredLibraryTabTarget(search: LibrarySearch, hash: string): AppAddress | null {
  const { tab, round, ...rest } = search;
  if (tab === 'rounds') {
    return { to: '/$locale/automations/', search: round ? { kind: 'documents', round } : { kind: 'documents' } };
  }
  if (tab === 'ontology' || tab === 'collections') {
    return {
      to: '/$locale/docs/',
      search: tab === 'collections' ? { ...rest, ontologyView: 'sets' } : rest,
      ...(hash === '' ? {} : { hash }),
    };
  }
  return null;
}

/** Answers a retired tab before the Wiki renders, replacing its own history entry. */
export function redirectRetiredLibraryTab(locale: AppLocale, search: LibrarySearch, hash: string): void {
  const target = retiredLibraryTabTarget(search, hash);
  if (target) throw redirect({ ...target, params: { locale }, replace: true });
}
