import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ListedRefs, PastDefault } from "@/shared/contract/git-history";
import { commitsPastDefault, repositoryRefs } from "@/shared/lib/git/repository/refs";
import { gitErrorMessage, gitLastFetch, gitPushSkipsHook, gitStatus, type GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { pastUnderNewNames, tipsOf, type Tips } from "./renamed-past";

export interface RepositoryState {
  status: GitStatusResult;
  /** When the followed branch was last fetched; `null` when no fetch is on record, `undefined` when not known. */
  lastFetchMs: number | null | undefined;
}

/** A read beside the status: when it fails the bar says nothing about it, and the app log keeps why. */
function unlessItFails<T>(read: Promise<T>): Promise<T | undefined> {
  return read.catch((error: unknown) => {
    reportWebviewError("unhandledrejection", error);
    return undefined;
  });
}

/** Git empties its record of the last fetch as the next one begins, so one that fails takes the age of the last good one along. */
const fetchedAt = new Map<string, number>();
const lastGoodFetch = (of: string, atMs: number | null | undefined): number | null | undefined => {
  if (typeof atMs === "number") fetchedAt.set(of, atMs);
  return atMs === null ? (fetchedAt.get(of) ?? null) : atMs;
};

/** Both reads start at once: together they take as long as the slower one. */
async function readRepositoryState(vaultPath: string): Promise<RepositoryState | null> {
  const lastFetch = gitLastFetch(vaultPath);
  // Outside a repository it has nothing to answer from, and the status says so.
  // eslint-disable-next-line no-restricted-syntax -- awaited below where it counts; this only keeps a refusal nobody waits for out of the log
  lastFetch.catch(() => {});
  const status = await gitStatus(vaultPath);
  if (!status) return null;
  const lastFetchMs = status.upstream ? lastGoodFetch(`${vaultPath}\n${status.upstream}`, await unlessItFails(lastFetch)) : null;
  return { status, lastFetchMs };
}

/** What a read came to, not on the screen before `land`: the files beside it may still be on their way. */
interface StateRead {
  land: () => void;
}

/**
 * What the repository names, read whenever the bar is. It is shown with the bar where it has answered by
 * then, else by itself as soon as it has: a repository of a thousand branches holds back no changed file.
 */
function useRefs(vaultPath: string | null) {
  const [refs, remember] = useArrivalMemory<ListedRefs | null>(vaultPath && `${vaultPath}:git-refs`, null);
  /** The last answer since the person arrived, and the folder it is of. */
  const [fresh, setFresh] = useState<{ vaultPath: string; refs: ListedRefs } | null>(null);
  const asked = useRef(0);
  const newest = useRef(0);
  /** Starts the read, and answers what shows it. */
  const readRefs = useCallback(
    (isOnScreen: () => boolean): (() => void) => {
      if (!vaultPath) return () => {};
      asked.current += 1;
      const mine = asked.current;
      let answer: ListedRefs | null | undefined;
      let isWanted = false;
      const show = () => {
        if (!answer || !isOnScreen() || mine < newest.current) return;
        newest.current = mine;
        remember(answer);
        setFresh({ vaultPath, refs: answer });
      };
      void unlessItFails(repositoryRefs(vaultPath)).then((read) => {
        answer = read;
        if (isWanted) show();
      });
      return () => {
        isWanted = true;
        show();
      };
    },
    [vaultPath, remember],
  );
  return { refs, freshRefs: fresh?.vaultPath === vaultPath ? fresh.refs : null, readRefs };
}

/**
 * Commits that the default branch does not hold, by branch, counted once the names are on the screen.
 * `undefined` until an answer is known, `null` without a default branch.
 */
export function usePastDefault(vaultPath: string | null, freshRefs: ListedRefs | null): PastDefault | null | undefined {
  const [past, remember] = useArrivalMemory<{ is: PastDefault | null; tips: Tips } | null>(vaultPath && `${vaultPath}:git-past-default`, null);
  useEffect(() => {
    if (!vaultPath || freshRefs === null) return undefined;
    let isOver = false;
    void unlessItFails(commitsPastDefault(vaultPath)).then((is) => {
      if (!isOver && is !== undefined) remember({ is, tips: tipsOf(freshRefs) });
    });
    return () => {
      isOver = true;
    };
  }, [vaultPath, freshRefs, remember]);
  return useMemo(() => {
    if (past === null) return undefined;
    return past.is === null || freshRefs === null ? past.is : pastUnderNewNames(past.is, past.tips, freshRefs);
  }, [past, freshRefs]);
}

/**
 * The repository as the bar shows it. The last read is remembered per folder, so coming back shows it
 * at once while a new one runs.
 */
export function useRepositoryState(vaultPath: string | null, failureLookup: FailureLookup) {
  const [state, remember] = useArrivalMemory<RepositoryState | null>(vaultPath && `${vaultPath}:git-state`, null);
  const { refs, freshRefs, readRefs } = useRefs(vaultPath);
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
    const landRefs = readRefs(isOnScreen);
    const landing = (now: RepositoryState | null, reason: string | null) => () => {
      landRefs();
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
  }, [vaultPath, isOnScreen, readRefs, remember, failureLookup]);

  return { state, refs, freshRefs, unreadable, readState, landed, isOnScreen };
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
