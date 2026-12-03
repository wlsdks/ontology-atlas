import type { AppAddress } from '@/shared/lib/navigation/app-address';

interface DocsVaultAddressInput {
  slug?: string | null;
  hash?: string | null;
  dogfood?: boolean;
  via?: string | null;
}

/** A document in the reader at `/docs/`, the map's Documents view. */
export function docsVaultAddress({
  slug,
  hash,
  dogfood,
  via,
}: DocsVaultAddressInput = {}): AppAddress {
  const normalizedSlug = slug?.trim();
  const normalizedHash = hash?.trim().replace(/^#/, '');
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
