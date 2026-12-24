import { redirect } from '@tanstack/react-router';

import type { AppLocale } from '@/i18n/locales';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';

/** Where `/docs/?slug=wiki/…` leads: a wiki page has one reader, the Wiki. Any other document stays (`null`). */
export function wikiPageTarget({ slug, dogfood }: LibrarySearch, hash: string): AppAddress | null {
  if (dogfood || !slug?.startsWith('wiki/')) return null;
  return { to: '/$locale/library/', search: { tab: 'wiki', page: slug }, ...(hash === '' ? {} : { hash }) };
}

/** Answers a wiki page's address before the Documents view renders, replacing its own history entry. */
export function redirectWikiPage(locale: AppLocale, search: LibrarySearch, hash: string): void {
  const target = wikiPageTarget(search, hash);
  if (target) throw redirect({ ...target, params: { locale }, replace: true });
}
