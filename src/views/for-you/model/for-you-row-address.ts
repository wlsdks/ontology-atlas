import { docsVaultAddress, OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { Acts } from '@/shared/lib/atlas-client/call';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

import type { ForYouCutOffRow, ForYouRow } from './for-you-row';

/** Unverified, on the line itself where it is known. */
export const unverifiedLineAddress = (slug: string, line: number | null): AppAddress =>
  line === null ? DESTINATION_ADDRESS.unverified : withSearch(DESTINATION_ADDRESS.unverified, { line: `${slug}:${line}` });

const CUT_OFF_ADDRESS: Partial<Record<keyof Acts, AppAddress>> = {
  work_status_cleanup: DESTINATION_ADDRESS.workStatus,
  work_status_cleanup_put_back: DESTINATION_ADDRESS.workStatus,
  fix_worktree_delete: withSearch(DESTINATION_ADDRESS.map, { lens: 'workarounds' }),
  server_stop: DESTINATION_ADDRESS.workStatus,
};

/** Where the person can look at what became of a change without an ending; `null` where Atlas cannot say. */
export function cutOffAddress({ cutOff }: ForYouCutOffRow): AppAddress | null {
  if (cutOff.isOfANewerAtlas || cutOff.on === null || !Object.hasOwn(CUT_OFF_ADDRESS, cutOff.act)) return null;
  return CUT_OFF_ADDRESS[cutOff.act as keyof Acts] ?? null;
}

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
    case 'cutOff':
      return cutOffAddress(row) ?? DESTINATION_ADDRESS.forYou;
  }
}
