import { useSyncExternalStore } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

/**
 * Whether a folder's last Build from code ended with the map unfinished: said from its start until
 * the map is finalized. The server finalizes only a checked map whose code is connected, so a
 * finalize that went through is what finished means. One in this panel says so at once; the disk
 * then has the word, since a coding agent may finalize too and an Undo may take a finalize back.
 * It is kept per folder, outside the conversation, since Clear and leaving the page finish no map.
 */
export const FINALIZE_TOOL = 'finalize_project_meaning';

interface Build {
  /** As the server dates a finalize, so the two compare as text. */
  startedAt: string;
  finished: boolean;
}

const keyOf = (vaultPath: string) => `${vaultPath}:last-build`;
const listeners = new Set<() => void>();

function keep(vaultPath: string, build: Build): void {
  writeArrivalMemory(keyOf(vaultPath), build);
  for (const listener of listeners) listener();
}

export function noteBuildStarted(vaultPath: string): void {
  keep(vaultPath, { startedAt: new Date().toISOString(), finished: false });
}

export function noteFinalized(vaultPath: string): void {
  const build = readArrivalMemory<Build>(keyOf(vaultPath));
  if (build) keep(vaultPath, { ...build, finished: true });
}

/** The newest finalize the folder holds, as Rust read it; null when it holds none that reads. */
export function noteFinalizeOnDisk(vaultPath: string, finalizedAt: string | null): void {
  const build = readArrivalMemory<Build>(keyOf(vaultPath));
  if (build) keep(vaultPath, { ...build, finished: finalizedAt !== null && finalizedAt > build.startedAt });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBuildUnfinished(vaultPath: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => vaultPath !== null && readArrivalMemory<Build>(keyOf(vaultPath))?.finished === false,
    () => false,
  );
}
