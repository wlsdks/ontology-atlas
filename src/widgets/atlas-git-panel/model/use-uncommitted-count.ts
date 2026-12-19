import { useEffect, useSyncExternalStore } from "react";

import { gitDiff } from "@/shared/lib/git/tauri-git";
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * How many documents the open folder has edited since its last commit, for the rail's Git tile. One
 * count per folder, written by whichever read is newest: this hook's own, or the Git screen's, so a
 * commit made on that screen clears the badge in the same moment and the two never disagree.
 */
const counts = new Map<string, number>();
const listeners = new Set<() => void>();
/** Rises with every published count, so a read that started before a newer answer is dropped. */
let published = 0;

export function publishUncommittedCount(vaultPath: string, count: number): void {
  published += 1;
  if (counts.get(vaultPath) === count) return;
  counts.set(vaultPath, count);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function readUncommittedCount(vaultPath: string): Promise<void> {
  const startedAt = published;
  // Outside a repository there is nothing to commit, and git says so by failing; the app log keeps why.
  const diff = await gitDiff(vaultPath, { includePatch: false }).catch((error: unknown) => {
    reportWebviewError('unhandledrejection', error);
    return null;
  });
  if (published === startedAt) publishUncommittedCount(vaultPath, diff?.files.length ?? 0);
}

/**
 * Read after the first paint, again when `folderStamp` changes (the folder's files did) and when the
 * window takes focus, since a commit in a terminal changes no file. Zero without an app folder.
 */
export function useUncommittedCount(vaultPath: string | null, folderStamp: unknown): number {
  useEffect(() => {
    if (!vaultPath) return;
    const read = () => void readUncommittedCount(vaultPath);
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [vaultPath, folderStamp]);
  return useSyncExternalStore(
    subscribe,
    () => (vaultPath ? counts.get(vaultPath) ?? 0 : 0),
    () => 0,
  );
}
