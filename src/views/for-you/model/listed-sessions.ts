import { useEffect, useSyncExternalStore } from 'react';

let listed: number | null = null;
const hearers = new Set<() => void>();

function say(count: number | null): void {
  if (count === listed) return;
  listed = count;
  for (const hear of hearers) hear();
}

function subscribe(hear: () => void): () => void {
  hearers.add(hear);
  return () => hearers.delete(hear);
}

/** Tells the rail how many sessions the open page lists: `null` while its list is not read, as once it closes. */
export function useSayListedSessions(count: number | null): void {
  useEffect(() => say(count), [count]);
  useEffect(() => () => say(null), []);
}

/** How many Claude Code sessions the open page lists; `null` while it is closed or has not read them. */
export function useListedSessionCount(): number | null {
  return useSyncExternalStore(subscribe, () => listed, () => null);
}
