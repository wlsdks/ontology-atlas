import { useEffect, useState } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';

export type OpeningTab = 'recheck' | 'merged';

export interface OpeningFacts {
  /** The list holds a row, or one was settled here. */
  hasRows: boolean;
  /** No row is on its way, and none listed is one a mark already settled. */
  isListRead: boolean;
}

/** The tab Review opens on where no one chose: Merged only once it is known that To review asks nothing; `null` until then. */
export function openingTab({ hasRows, isListRead }: OpeningFacts): OpeningTab | null {
  if (!isListRead) return null;
  return hasRows ? 'recheck' : 'merged';
}

/**
 * The opening tab of `folder`, taken once for as long as the page is drawn, so it never moves under
 * the person. A return whose facts are still being read opens as the last visit did.
 */
export function useOpeningTab(folder: string, facts: OpeningFacts | null): OpeningTab | null {
  const [lastTime, setLastTime] = useArrivalMemory<OpeningTab | null>(`${folder}:changes-opening-tab`, null);
  const [opened, setOpened] = useState<{ folder: string; tab: OpeningTab } | null>(null);
  const now = facts && openingTab(facts);
  const first = facts && (now ?? lastTime);
  const isOpened = opened?.folder === folder;
  if (!isOpened && first) setOpened({ folder, tab: first });
  useEffect(() => {
    if (now) setLastTime(now);
  }, [now, setLastTime]);
  return isOpened ? opened.tab : null;
}
