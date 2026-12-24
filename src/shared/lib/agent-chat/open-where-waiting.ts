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

/** The docks, by folder and screen, that were open when their screen was last on show; for this run of the app. */
const leftOpen = new Set<string>();

/** Why a screen opens its conversation on arrival: a card needs the person there, or they left it open. */
export type OpensBecause = 'waits' | 'leftOpen';

/**
 * A screen opens its conversation on arrival, once, when the agent waits there on a card, or when the
 * person left it open: whatever door brought them here (a For you row, the rail) leads to the
 * conversation, not to a closed dock. `folderRoot` stays null until the screen can draw its
 * conversation (folder and agent known); the check runs the first time it is given for this door, so a
 * later wait or a dock the person closed is left as they have it. A screen remembers its dock by
 * giving `isOpen`, whether it is open now.
 */
export function useOpenWhereWaiting(folderRoot: string | null, door: AppAddress, open: (because: OpensBecause) => void, isOpen: boolean | undefined): void {
  const checked = useRef<string | null>(null);
  const openRef = useLatestRef(open);
  const doorKey = `${door.to ?? ''}${paramsText(door)}${stringifySearch(addressSearch(door))}`;
  const doorRef = useLatestRef(door);
  useEffect(() => {
    if (!folderRoot) return;
    const key = `${folderRoot}\n${doorKey}`;
    if (checked.current === key) return;
    checked.current = key;
    if (waitsBehindDoor(folderRoot, doorRef.current)) openRef.current('waits');
    else if (leftOpen.has(key)) openRef.current('leftOpen');
  }, [folderRoot, doorKey, doorRef, openRef]);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!folderRoot || isOpen === undefined) return;
    const key = `${folderRoot}\n${doorKey}`;
    if (isOpen) leftOpen.add(key);
    // A dock not opened yet since its screen came says nothing: only one that closes was closed.
    else if (wasOpen.current) leftOpen.delete(key);
    wasOpen.current = isOpen;
  }, [folderRoot, doorKey, isOpen]);
}
