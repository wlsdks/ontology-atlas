import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { gitRepositoryHistory, type GitPastCommit } from "@/shared/lib/git/repository/history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useDebounced } from "@/shared/lib/scheduling/use-debounced";

/** Typing this still is a search; Rust answers one over 19,000 commits in a quarter of a second. */
const TYPING_RESTS_MS = 150;

export interface PastCommits {
  commits: GitPastCommit[];
  from: string | null;
  more: boolean;
  /** The search these commits answer; `null` for the plain history. */
  query: string | null;
  /** The `HEAD` they were read at. */
  head: string | null;
}

/** `before` with the pages after it, until `wanted` commits are read; `null` once a newer question was asked. */
async function readPages(vaultPath: string, wanted: number, before: PastCommits, isNewest: () => boolean): Promise<PastCommits | null> {
  let next = before;
  while (next.more && next.commits.length < wanted) {
    const page = await gitRepositoryHistory(vaultPath, { from: next.from, skip: next.commits.length, query: next.query });
    if (!page || !isNewest()) return null;
    next = { ...next, commits: [...next.commits, ...page.commits], from: page.from, more: page.more };
  }
  return next;
}

/**
 * The branch's commits, or those a search finds, 200 at a time. The plain history is remembered for a
 * return to the screen. When `HEAD` moves it is read again down to where the person had come, so the
 * rows they look at stay in the list. Until an answer lands the one before stays drawn. `acts` counts
 * what a person did since they arrived: each reads the commits again too.
 */
export function usePastCommits(vaultPath: string, head: string | null | undefined, typed: string, acts: number) {
  const [plain, setPlain] = useArrivalMemory<PastCommits | null>(`${vaultPath}:git-commits`, null);
  const [found, setFound] = useState<PastCommits | null>(null);
  const [failed, setFailed] = useState(false);
  const settled = useDebounced(typed.trim(), TYPING_RESTS_MS);
  const query = settled === "" ? null : settled;
  const asked = useRef(0);

  const readDownTo = useCallback(
    (wanted: number, forQuery: string | null, before: PastCommits | null) => {
      asked.current += 1;
      const mine = asked.current;
      const isNewest = () => mine === asked.current;
      readPages(vaultPath, wanted, before ?? { commits: [], from: null, more: true, query: forQuery, head: head ?? null }, isNewest).then(
        (next) => {
          if (!next) return;
          setFailed(false);
          if (forQuery === null) setPlain(next);
          setFound(forQuery === null ? null : next);
        },
        (error: unknown) => {
          if (!isNewest()) return;
          reportWebviewError("unhandledrejection", error);
          setFailed(true);
        },
      );
    },
    [vaultPath, head, setPlain],
  );

  const shown = found ?? plain;
  const isCurrent = shown !== null && shown.query === query && shown.head === (head ?? null);
  const loaded = plain?.commits.length ?? 0;
  const retry = () => readDownTo(query === null ? Math.max(1, loaded) : 1, query, null);
  const readAfter = useRef(acts);
  const readIfOld = useEffectEvent(() => {
    // Which commit the branch stands on comes with the changed files; until then nothing is asked twice.
    if (head === undefined || (isCurrent && readAfter.current === acts)) return;
    readAfter.current = acts;
    retry();
  });
  useEffect(() => readIfOld(), [vaultPath, head, query, acts]);

  const readMore = useCallback(() => {
    if (shown?.more && isCurrent) readDownTo(shown.commits.length + 1, shown.query, shown);
  }, [shown, isCurrent, readDownTo]);

  return { shown, plain, newest: plain?.commits[0]?.hash ?? null, failed, readMore, retry };
}
