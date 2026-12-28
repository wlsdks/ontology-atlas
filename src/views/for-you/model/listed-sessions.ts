import { useEffect, useSyncExternalStore } from 'react';

let listed = 0;
const hearers = new Set<() => void>();

function say(count: number): void {
  if (count === listed) return;
  listed = count;
  for (const hear of hearers) hear();
}

function subscribe(hear: () => void): () => void {
  hearers.add(hear);
  return () => hearers.delete(hear);
}

/** Tells the rail how many sessions the open page lists, and that none is listed once it closes. */
export function useSayListedSessions(count: number): void {
  useEffect(() => say(count), [count]);
  useEffect(() => () => say(0), []);
}

/** How many Claude Code sessions the open page lists; none while it is closed, when no list is read. */
export function useListedSessionCount(): number {
  return useSyncExternalStore(subscribe, () => listed, () => 0);
}
