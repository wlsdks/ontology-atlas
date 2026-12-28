import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

interface DocsVaultAddressInput {
  slug?: string | null;
  hash?: string | null;
  dogfood?: boolean;
  via?: string | null;
}

/** `via` for a document opened from Review; Review itself remembers its tab and its chosen row. */
export const OPENED_FROM_REVIEW = 'review';

/** `via` for a document opened from Needs you; that screen itself remembers the row it was opened at. */
export const OPENED_FROM_NEEDS_YOU = 'needsYou';

/** `via` for a document opened from the Wiki's list of what is not known, which itself remembers its place. */
export const OPENED_FROM_WIKI = 'wiki';

const OPENED_FROM_PROJECT = /^project:(.+)$/;

/** `via` for a document opened from a project's Domains page. */
export const openedFromProject = (slug: string) => `project:${slug}`;

/** The project whose Domains page `via` names, or null. */
export const parseOpenedFromProject = (via: string | null | undefined): string | null => OPENED_FROM_PROJECT.exec(via ?? '')?.[1] ?? null;

/** Whether a document is read in the Wiki rather than in Documents. */
export const isReadInWiki = (slug: string) => slug.startsWith('wiki/');

/** A document where it is read: a wiki page in the Wiki, any other at `/docs/`, the map's Documents view. */
export function docsVaultAddress({
  slug,
  hash,
  dogfood,
  via,
}: DocsVaultAddressInput = {}): AppAddress {
  const normalizedSlug = slug?.trim();
  const normalizedHash = hash?.trim().replace(/^#/, '');
  if (!dogfood && normalizedSlug && isReadInWiki(normalizedSlug)) {
    return { ...withSearch(DESTINATION_ADDRESS.library, { tab: 'wiki', page: normalizedSlug }), ...(normalizedHash ? { hash: normalizedHash } : {}) };
  }
  const search: Record<string, string> = {};
  if (normalizedSlug) search.slug = normalizedSlug;
  if (dogfood) search.dogfood = '1';
  if (via) search.via = via;
  return {
    to: '/$locale/docs/',
    search,
    ...(normalizedHash ? { hash: normalizedHash } : {}),
  };
}
