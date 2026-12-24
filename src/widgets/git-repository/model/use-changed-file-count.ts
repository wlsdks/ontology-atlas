import { useEffect, useSyncExternalStore } from "react";

import { gitChangedFileCount } from "@/shared/lib/git/tauri-git";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

/**
 * How many files of the open folder's repository changed since its last commit, for the rail's Git
 * tile and the Git screen's bar. One count per folder, so the two never disagree.
 */
const counts = new Map<string, number>();
const listeners = new Set<() => void>();
/** The newest read asked for; an answer to an older one is dropped. */
let asked = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Asks Git again. `null` and a failed read say nothing about the files, so the last number stays. */
export async function refreshChangedFileCount(vaultPath: string): Promise<void> {
  asked += 1;
  const mine = asked;
  const count = await gitChangedFileCount(vaultPath).catch((error: unknown) => {
    reportWebviewError("unhandledrejection", error);
    return null;
  });
  if (count === null || mine !== asked || counts.get(vaultPath) === count) return;
  counts.set(vaultPath, count);
  for (const listener of listeners) listener();
}

/** The last count read for the folder, or `null` before the first one. */
export function useKnownChangedFileCount(vaultPath: string | null): number | null {
  return useSyncExternalStore(
    subscribe,
    () => (vaultPath ? counts.get(vaultPath) ?? null : null),
    () => null,
  );
}

/**
 * Reads after the first paint, again when `folderStamp` changes (the folder's files did) and when the
 * window takes focus, since a commit in a terminal changes no file. Zero without an app folder.
 */
export function useChangedFileCount(vaultPath: string | null, folderStamp: unknown): number {
  useEffect(() => {
    if (!vaultPath) return;
    const read = () => void refreshChangedFileCount(vaultPath);
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [vaultPath, folderStamp]);
  return useKnownChangedFileCount(vaultPath) ?? 0;
}
