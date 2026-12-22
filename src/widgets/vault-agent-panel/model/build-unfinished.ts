import { useSyncExternalStore } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/**
 * Whether a folder's last Build from code ended with the map unfinished: said from its start until
 * any turn or Apply there finalizes. The server finalizes only a checked map whose code is
 * connected, so a finalize that went through is what finished means. It is kept per folder, outside
 * the conversation, since Clear and leaving the page finish no map.
 */
export const FINALIZE_TOOL = 'finalize_project_meaning';

const keyOf = (vaultPath: string) => `${vaultPath}:build-unfinished`;
const listeners = new Set<() => void>();

export function noteBuildUnfinished(vaultPath: string, unfinished: boolean): void {
  writeArrivalMemory(keyOf(vaultPath), unfinished);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBuildUnfinished(vaultPath: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => vaultPath !== null && readArrivalMemory<boolean>(keyOf(vaultPath)) === true,
    () => false,
  );
}
