import { useCallback, useEffect, useRef, useState } from "react";

import { gitErrorMessage, gitLastFetch, gitPushSkipsHook, gitStatus, type GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

export interface RepositoryState {
  status: GitStatusResult;
  /** When the followed branch was last fetched; `null` when no fetch is on record, `undefined` when not known. */
  lastFetchMs: number | null | undefined;
  /** When this was read, which relative times are measured from. */
  readAtMs: number;
}

/** A read beside the status: when it fails the bar says nothing about it, and the app log keeps why. */
function unlessItFails<T>(read: Promise<T>): Promise<T | undefined> {
  return read.catch((error: unknown) => {
    reportWebviewError("unhandledrejection", error);
    return undefined;
  });
}

/** Both reads start at once: together they take as long as the slower one. */
async function readRepositoryState(vaultPath: string): Promise<RepositoryState | null> {
  const lastFetch = gitLastFetch(vaultPath);
  // Outside a repository it has nothing to answer from, and the status says so.
  // eslint-disable-next-line no-restricted-syntax -- awaited below where it counts; this only keeps a refusal nobody waits for out of the log
  lastFetch.catch(() => {});
  const status = await gitStatus(vaultPath);
  if (!status) return null;
  const lastFetchMs = status.upstream ? await unlessItFails(lastFetch) : null;
  return { status, lastFetchMs, readAtMs: Date.now() };
}

/** What a read came to, not on the screen before `land`: the files beside it may still be on their way. */
interface StateRead {
  land: () => void;
}

/**
 * The repository as the bar shows it. The last read is remembered per folder, so coming back shows it
 * at once while a new one runs.
 */
export function useRepositoryState(vaultPath: string | null, failureLookup: FailureLookup) {
  const [state, remember] = useArrivalMemory<RepositoryState | null>(vaultPath && `${vaultPath}:git-state`, null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const asked = useRef(0);
  /** Reads overlap and Git answers in any order: none lands over one that was asked later. */
  const newest = useRef(0);
  /** What the last read came to, also before it is drawn; `null` when it failed. */
  const landed = useRef<RepositoryState | null>(null);
  const folder = useLatestRef(vaultPath);
  /** Asked by what began in this folder: another one may be open by the time it ends. */
  const isOnScreen = useCallback(() => folder.current === vaultPath, [folder, vaultPath]);

  const readState = useCallback((): Promise<StateRead> => {
    if (!vaultPath) return Promise.resolve({ land: () => {} });
    asked.current += 1;
    const mine = asked.current;
    const landing = (now: RepositoryState | null, reason: string | null) => () => {
      if (!isOnScreen() || mine < newest.current) return;
      newest.current = mine;
      landed.current = now;
      setUnreadable(reason);
      if (now) remember(now);
    };
    return readRepositoryState(vaultPath).then(
      (now) => ({ land: landing(now, null) }),
      (error: unknown) => ({ land: landing(null, gitErrorMessage(error, failureLookup)) }),
    );
  }, [vaultPath, isOnScreen, remember, failureLookup]);

  return { state, unreadable, readState, landed, isOnScreen };
}

/** Whether a push from Atlas leaves out this repository's pre-push hook. Asked only where Push can act. */
export function usePushSkipsHook(vaultPath: string | null, pushActs: boolean): boolean {
  const [skips, setSkips] = useArrivalMemory(vaultPath && `${vaultPath}:git-pre-push`, false);
  useEffect(() => {
    if (!vaultPath || !pushActs) return undefined;
    let isOver = false;
    void unlessItFails(gitPushSkipsHook(vaultPath)).then((answer) => {
      if (!isOver && answer !== undefined) setSkips(answer);
    });
    return () => {
      isOver = true;
    };
  }, [vaultPath, pushActs, setSkips]);
  return pushActs && skips;
}
