import { docsVaultAddress } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

/** Where a file a run named opens: a wiki page or a source in the Wiki, any other document in Documents. */
export function runFileAddress(path: string): AppAddress {
  const slug = path.replace(/\.md$/, '');
  if (path.startsWith('wiki/')) return withSearch(DESTINATION_ADDRESS.library, { tab: 'wiki', page: slug });
  if (path.startsWith('sources/')) return withSearch(DESTINATION_ADDRESS.library, { tab: 'sources', source: path });
  return docsVaultAddress({ slug });
}

/** The Wiki's Sources overview, whose write button takes the changed sources with the unwritten ones. */
export const WRITE_AGAIN_ADDRESS = withSearch(DESTINATION_ADDRESS.library, { tab: 'sources' });
