import { docsVaultAddress, OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

import type { ForYouRow } from './for-you-row';

/** Unverified, on the line itself where it is known. */
export const unverifiedLineAddress = (slug: string, line: number | null): AppAddress =>
  line === null ? DESTINATION_ADDRESS.unverified : withSearch(DESTINATION_ADDRESS.unverified, { line: `${slug}:${line}` });

/** The screen where a row is decided, already pointed at it where that screen takes an address. */
export function forYouRowAddress(row: ForYouRow): AppAddress {
  switch (row.kind) {
    case 'ask':
      return row.door;
    case 'session':
      return DESTINATION_ADDRESS.workStatus;
    case 'kept':
      return docsVaultAddress({ slug: row.slug, via: OPENED_FROM_NEEDS_YOU });
    case 'question':
      return unverifiedLineAddress(row.slug, row.line);
    case 'harness':
      return withSearch(DESTINATION_ADDRESS.architecture, { view: 'improve' });
  }
}
