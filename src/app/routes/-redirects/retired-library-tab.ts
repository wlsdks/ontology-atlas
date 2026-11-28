import { redirect } from '@tanstack/react-router';

import type { AppLocale } from '@/i18n/locales';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { firstSearchText } from '@/shared/lib/navigation/search-text';

/**
 * The Library's retired tabs answer before the Library renders, replacing their own history entry:
 * `?tab=rounds` was the check history, now the documents lane of Automations, and
 * `?tab=collections` was the saved sets, now a view of the Ontology tab. The sets link keeps every
 * other key and its hash, since it still opens the Library.
 */
export function redirectRetiredLibraryTab(locale: AppLocale, search: LibrarySearch, hash: string): void {
  const tab = firstSearchText(search.tab);
  if (tab === 'rounds') {
    const round = firstSearchText(search.round);
    throw redirect({
      to: '/$locale/automations/',
      params: { locale },
      search: round ? { kind: 'documents', round } : { kind: 'documents' },
      replace: true,
    });
  }
  if (tab === 'collections') {
    throw redirect({
      to: '/$locale/library/',
      params: { locale },
      search: { ...search, tab: 'ontology', ontologyView: 'sets' },
      ...(hash === '' ? {} : { hash }),
      replace: true,
    });
  }
}
