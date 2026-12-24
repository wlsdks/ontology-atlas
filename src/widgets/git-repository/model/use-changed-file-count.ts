import { useEffect, useSyncExternalStore } from "react";

import { gitChangedFileCount } from "@/shared/lib/git/tauri-git";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

/**
 * How many files of the open folder's repository changed since its last commit, for the rail's Git
 * tile and the Git screen's bar. One count per folder, so the two never disagree.
 */
const counts = new Map<string, number>();
const listeners = new Set<() => void>();
interface Reading {
  current: Promise<void>;
  /** The read that starts when `current` ends, for everyone who asked meanwhile. */
  next: Promise<void> | null;
}
/** The folders being read. Git goes over the whole repository for one count, so one runs at a time. */
const readings = new Map<string, Reading>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `null` and a failed read say nothing about the files, so the last number stays. */
async function readCount(vaultPath: string): Promise<void> {
  const count = await gitChangedFileCount(vaultPath).catch((error: unknown) => {
    reportWebviewError("unhandledrejection", error);
    return null;
  });
  if (count === null || counts.get(vaultPath) === count) return;
  counts.set(vaultPath, count);
  for (const listener of listeners) listener();
}

function startReading(vaultPath: string): Promise<void> {
  const reading: Reading = { current: readCount(vaultPath), next: null };
  readings.set(vaultPath, reading);
  return reading.current.then(() => {
    if (!reading.next) readings.delete(vaultPath);
  });
}

/** Asks Git again, and settles once a read that started after this call has answered. */
export function refreshChangedFileCount(vaultPath: string): Promise<void> {
  const reading = readings.get(vaultPath);
  if (!reading) return startReading(vaultPath);
  reading.next ??= reading.current.then(() => startReading(vaultPath));
  return reading.next;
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
 * window takes focus, since a commit in a terminal changes no file. A hidden window reads nothing
 * until it is shown. Zero without an app folder.
 */
export function useChangedFileCount(vaultPath: string | null, folderStamp: unknown): number {
  useEffect(() => {
    if (!vaultPath) return;
    const read = () => {
      if (document.visibilityState === "visible") void refreshChangedFileCount(vaultPath);
    };
    read();
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [vaultPath, folderStamp]);
  return useKnownChangedFileCount(vaultPath) ?? 0;
}
