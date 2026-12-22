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

async function readRepositoryState(vaultPath: string): Promise<RepositoryState | null> {
  const status = await gitStatus(vaultPath);
  if (!status) return null;
  const lastFetchMs = status.upstream ? await unlessItFails(gitLastFetch(vaultPath)) : null;
  return { status, lastFetchMs, readAtMs: Date.now() };
}

/**
 * The repository as the bar shows it: read on arrival, on `refresh` and when the window takes focus,
 * since a commit in a terminal changes no file. The last read is remembered per folder, so coming back
 * shows it at once while a new one runs.
 */
export function useRepositoryState(vaultPath: string | null, failureLookup: FailureLookup) {
  const [state, remember] = useArrivalMemory<RepositoryState | null>(vaultPath && `${vaultPath}:git-state`, null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  /** Reads overlap and Git answers in any order: only the newest may land. */
  const asked = useRef(0);

  const refresh = useCallback((): Promise<RepositoryState | null> => {
    if (!vaultPath) return Promise.resolve(null);
    asked.current += 1;
    const mine = asked.current;
    return readRepositoryState(vaultPath).then(
      (next) => {
        if (mine === asked.current) {
          setUnreadable(null);
          if (next) remember(next);
        }
        return next;
      },
      (error: unknown) => {
        if (mine === asked.current) setUnreadable(gitErrorMessage(error, failureLookup));
        return null;
      },
    );
  }, [vaultPath, remember, failureLookup]);

  const read = useEffectEvent(() => void refresh());
  useEffect(() => {
    read();
    const again = () => read();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [vaultPath]);

  return { state, unreadable, refresh };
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
