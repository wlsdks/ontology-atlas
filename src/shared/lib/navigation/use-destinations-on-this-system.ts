import { useMemo } from 'react';

import type { RailDestinationId } from '@/shared/config/destinations';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';

/** The destinations a folder has, without This computer where Atlas reads no load: in a browser, on Linux and on Windows. */
export function useDestinationsOnThisSystem(ofFolder: ReadonlySet<RailDestinationId>): ReadonlySet<RailDestinationId> {
  const isRead = useHydrated() && isWorkStatusAvailable() && hostPlatformFrom(navigator.userAgent) === 'macos';
  return useMemo(() => (isRead ? ofFolder : new Set([...ofFolder].filter((id) => id !== 'thisComputer'))), [isRead, ofFolder]);
}
