import { useEffect, useRef } from 'react';

import { compareText } from '@/shared/lib/locale-text/text-order';
import { addressSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { chatWaits, type ChatWait } from './chat-waits';

function paramsText(address: AppAddress): string {
  const { params } = address;
  if (typeof params !== 'object' || params === null) return '';
  return JSON.stringify(Object.entries(params).sort(([a], [b]) => compareText(a, b)));
}

/** Whether two doors open the same screen: one path, the same parameters and the same query. */
export function sameDoor(a: AppAddress, b: AppAddress): boolean {
  return a.to === b.to
    && paramsText(a) === paramsText(b)
    && stringifySearch(addressSearch(a)) === stringifySearch(addressSearch(b));
}

/** Whether a conversation of this folder waits on a card that the screen behind `door` holds. */
export function waitsBehindDoor(
  folderRoot: string,
  door: AppAddress,
  waits: ReadonlyMap<string, ChatWait> = chatWaits.read(),
): boolean {
  for (const wait of waits.values()) {
    if (wait.folderRoot === folderRoot && wait.door && sameDoor(wait.door, door)) return true;
  }
  return false;
}

/**
 * A screen whose conversation was put away while its agent waits on a card opens that conversation
 * on arrival, once: whatever door brought the person here (a For you row, the rail) leads to the card,
 * not to a closed dock. `folderRoot` stays null until the screen can draw its conversation (folder and
 * agent known); the check runs the first time it is given for this door, so a later wait or a dock the
 * person closed is left as they have it.
 */
export function useOpenWhereWaiting(folderRoot: string | null, door: AppAddress, open: () => void): void {
  const checked = useRef<string | null>(null);
  const openRef = useLatestRef(open);
  const doorKey = `${door.to ?? ''}${paramsText(door)}${stringifySearch(addressSearch(door))}`;
  const doorRef = useLatestRef(door);
  useEffect(() => {
    if (!folderRoot) return;
    const key = `${folderRoot}\n${doorKey}`;
    if (checked.current === key) return;
    checked.current = key;
    if (waitsBehindDoor(folderRoot, doorRef.current)) openRef.current();
  }, [folderRoot, doorKey, doorRef, openRef]);
}
