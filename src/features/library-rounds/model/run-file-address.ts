import { docsVaultAddress } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

/** Where a file a run named opens: a source in the Wiki, a document where `docsVaultAddress` reads it. */
export function runFileAddress(path: string): AppAddress {
  if (path.startsWith('sources/')) return withSearch(DESTINATION_ADDRESS.library, { tab: 'sources', source: path });
  return docsVaultAddress({ slug: path.replace(/\.md$/, '') });
}

/** The Wiki's Sources overview, whose write button takes the changed sources with the unwritten ones. */
export const WRITE_AGAIN_ADDRESS = withSearch(DESTINATION_ADDRESS.library, { tab: 'sources' });
