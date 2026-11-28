import type { AppAddress } from '@/shared/lib/navigation/app-address';

interface DocsVaultAddressInput {
  slug?: string | null;
  collection?: 'ontology';
  hash?: string | null;
  dogfood?: boolean;
  via?: string | null;
}

/** A document in the reader: an ontology document in the Library's Ontology tab, any other in `/docs/`. */
export function docsVaultAddress({
  slug,
  collection,
  hash,
  dogfood,
  via,
}: DocsVaultAddressInput = {}): AppAddress {
  const normalizedSlug = slug?.trim();
  const normalizedHash = hash?.trim().replace(/^#/, '');
  const search: Record<string, string> = {};
  if (collection === 'ontology') search.tab = 'ontology';
  if (normalizedSlug) search.slug = normalizedSlug;
  if (dogfood) search.dogfood = '1';
  if (via) search.via = via;
  return {
    to: collection === 'ontology' ? '/$locale/library/' : '/$locale/docs/',
    search,
    ...(normalizedHash ? { hash: normalizedHash } : {}),
  };
}
