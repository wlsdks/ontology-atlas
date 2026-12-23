import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { gitErrorMessage, gitLastFetch, gitPushSkipsHook, gitStatus, type GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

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
  now: RepositoryState | null;
  land: () => void;
}

/**
 * The repository as the bar shows it: read on arrival, on `refresh` and when the window takes focus,
 * since a commit in a terminal changes no file. The last read is remembered per folder, so coming back
 * shows it at once while a new one runs.
 */
export function useRepositoryState(vaultPath: string | null, failureLookup: FailureLookup) {
  const [state, remember] = useArrivalMemory<RepositoryState | null>(vaultPath && `${vaultPath}:git-state`, null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const asked = useRef(0);
  /** Reads overlap and Git answers in any order: none lands over one that was asked later. */
  const landed = useRef(0);

  const readState = useCallback((): Promise<StateRead> => {
    if (!vaultPath) return Promise.resolve({ now: null, land: () => {} });
    asked.current += 1;
    const mine = asked.current;
    const landing = (show: () => void) => () => {
      if (mine < landed.current) return;
      landed.current = mine;
      show();
    };
    return readRepositoryState(vaultPath).then(
      (now) => ({
        now,
        land: landing(() => {
          setUnreadable(null);
          if (now) remember(now);
        }),
      }),
      (error: unknown) => ({ now: null, land: landing(() => setUnreadable(gitErrorMessage(error, failureLookup))) }),
    );
  }, [vaultPath, remember, failureLookup]);
  const refresh = useCallback(async (): Promise<RepositoryState | null> => {
    const { now, land } = await readState();
    land();
    return now;
  }, [readState]);

  const read = useEffectEvent(() => void refresh());
  useEffect(() => {
    // A read of another folder that is still on its way belongs to a screen that is gone.
    landed.current = asked.current + 1;
    read();
    const again = () => read();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [vaultPath]);

  return { state, unreadable, readState, refresh };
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
