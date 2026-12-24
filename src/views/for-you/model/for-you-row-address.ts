import { docsVaultAddress, OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';
import type { Acts } from '@/shared/lib/atlas-client/call';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

import type { ForYouCutOffRow, ForYouRow } from './for-you-row';

/** Unverified, on the line itself where it is known. */
export const unverifiedLineAddress = (slug: string, line: number | null): AppAddress =>
  line === null ? DESTINATION_ADDRESS.unverified : withSearch(DESTINATION_ADDRESS.unverified, { line: `${slug}:${line}` });

interface CutOffScreen {
  address: AppAddress;
  /** The button that opens it, under `action`. */
  button: 'map' | 'workshop';
  /** Which folder of the project it shows. */
  shows: 'inOpenFolder' | 'inCodeFolder';
}

const MONITOR = { button: 'workshop', shows: 'inCodeFolder' } as const;
const WORKTREES: CutOffScreen = { ...MONITOR, address: withSearch(DESTINATION_ADDRESS.workStatus, { view: 'worktrees' }) };
const CUT_OFF_SCREENS: Partial<Record<keyof Acts, CutOffScreen>> = {
  work_status_cleanup: WORKTREES,
  work_status_cleanup_put_back: WORKTREES,
  server_stop: { ...MONITOR, address: withSearch(DESTINATION_ADDRESS.workStatus, { view: 'resources' }) },
  fix_worktree_delete: { address: withSearch(DESTINATION_ADDRESS.map, { lens: 'workarounds' }), button: 'map', shows: 'inOpenFolder' },
};

/** The screen of a change without an ending, and whether it was made in what that screen shows of the open project. */
export function cutOffWhere({ act, on, isOfANewerAtlas, ...isIn }: CutOffAct): { screen: CutOffScreen | null; place: 'here' | 'elsewhere' | 'unknown' } {
  const hasScreen = !isOfANewerAtlas && on !== null && Object.hasOwn(CUT_OFF_SCREENS, act);
  const screen = hasScreen ? (CUT_OFF_SCREENS[act as keyof Acts] ?? null) : null;
  const isHere = isIn[screen?.shows ?? 'inCodeFolder'];
  if (isHere === null) return { screen, place: screen ? 'unknown' : 'here' };
  return { screen, place: isHere ? 'here' : 'elsewhere' };
}

/** Where the person can look at what became of it; `null` where Atlas cannot say, or it is another project's. */
export function cutOffAddress({ cutOff }: ForYouCutOffRow): AppAddress | null {
  const { screen, place } = cutOffWhere(cutOff);
  return place === 'here' ? (screen?.address ?? null) : null;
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
