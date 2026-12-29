import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { gitRepositoryHistory, type GitPastCommit } from "@/shared/lib/git/repository/history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useDebounced } from "@/shared/lib/scheduling/use-debounced";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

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

/**
 * Whether `hash` was among the commits read `before` and the branch no longer has it, as after an amend.
 * Not told of one that may only be further down than `now` was read: a commit that came after it then
 * stands there, or everything was read.
 */
export function hasLeft(hash: string, before: PastCommits, now: PastCommits): boolean {
  const at = before.commits.findIndex((each) => each.hash === hash);
  if (at === -1) return false;
  const named = new Set(now.commits.map((each) => each.hash));
  if (named.has(hash)) return false;
  return !now.more || before.commits.slice(at + 1).some((each) => named.has(each.hash));
}

/**
 * `before` with the pages after it, until `wanted` commits are read; `null` once a newer question was asked.
 * `isOfAll`: the history shows every branch, so a search in it names no commit to start from and looks through them all.
 */
async function readPages(vaultPath: string, wanted: number, before: PastCommits, isOfAll: boolean, isNewest: () => boolean): Promise<PastCommits | null> {
  let next = before;
  while (next.more && next.commits.length < wanted) {
    const page = await gitRepositoryHistory(vaultPath, { from: isOfAll && next.query !== null ? null : next.from, skip: next.commits.length, query: next.query });
    if (!page || !isNewest()) return null;
    next = { ...next, commits: [...next.commits, ...page.commits], from: page.from, more: page.more };
  }
  return next;
}

/** Whose commits are read: those of what is checked out, or of a branch, tag or worktree beside it. */
export interface CommitsOf {
  /** Names them in what is remembered; `null` for what is checked out. */
  id: string | null;
  /** The commit it stands on now; `undefined` while that is not known, `null` before the first one. */
  head: string | null | undefined;
}

/**
 * The commits of one branch, or those of it a search finds, 200 at a time. The plain history is remembered for a
 * return to the screen. When `HEAD` moves it is read again down to where the person had come, so the
 * rows they look at stay in the list. Until an answer lands the one before stays drawn. `acts` counts
 * what a person did since they arrived: each reads the commits again too. Without `readsPlain` only a search
 * is asked for. `onRead` hears of the plain history read before and now.
 */
export function usePastCommits(vaultPath: string, { id, head }: CommitsOf, typed: string, acts: number, readsPlain: boolean, onRead: (before: PastCommits, now: PastCommits) => void) {
  const [plain, setPlain] = useArrivalMemory<PastCommits | null>(`${vaultPath}:git-commits${id === null ? "" : `:${id}`}`, null);
  const [found, setFound] = useState<PastCommits | null>(null);
  const [failed, setFailed] = useState(false);
  const settled = useDebounced(typed.trim(), TYPING_RESTS_MS);
  const query = settled === "" ? null : settled;
  const asked = useRef(0);
  const latest = useLatestRef({ plain, onRead });
  /** Waits for the answer of a search, unless the person types on. */
  const waiting = useRef<{ query: string; tell: (found: PastCommits) => void } | null>(null);
  useEffect(() => {
    waiting.current = null;
  }, [typed]);

  const readDownTo = useCallback(
    (wanted: number, forQuery: string | null, before: PastCommits | null) => {
      asked.current += 1;
      const mine = asked.current;
      const isNewest = () => mine === asked.current;
      readPages(vaultPath, wanted, before ?? { commits: [], from: id === null ? null : (head ?? null), more: true, query: forQuery, head: head ?? null }, id === null, isNewest).then(
        (next) => {
          if (!next) return;
          setFailed(false);
          if (forQuery === null) {
            const { plain: known, onRead: tell } = latest.current;
            if (known) tell(known, next);
            setPlain(next);
          } else if (waiting.current?.query === forQuery) {
            const { tell } = waiting.current;
            waiting.current = null;
            tell(next);
          }
          setFound(forQuery === null ? null : next);
        },
        (error: unknown) => {
          if (!isNewest()) return;
          reportWebviewError("unhandledrejection", error);
          setFailed(true);
        },
      );
    },
    [vaultPath, id, head, setPlain, latest],
  );

  /** No search, and somebody else shows the history: a search that ended leaves nothing behind. */
  const isIdle = query === null && !readsPlain;
  if (isIdle && found !== null) setFound(null);
  if (isIdle && failed) setFailed(false);
  const shown = found ?? plain;
  const isCurrent = shown !== null && shown.query === query && shown.head === (head ?? null);
  const loaded = plain?.commits.length ?? 0;
  const retry = () => readDownTo(query === null ? Math.max(1, loaded) : 1, query, null);
  const readAfter = useRef(acts);
  const readIfOld = useEffectEvent(() => {
    if (isIdle) {
      asked.current += 1;
      return;
    }
    // Which commit the branch stands on comes with the names or the changed files; until then nothing is asked twice.
    if (head === undefined || (isCurrent && readAfter.current === acts)) return;
    readAfter.current = acts;
    retry();
  });
  useEffect(() => readIfOld(), [vaultPath, id, head, query, acts, isIdle]);

  const readMore = useCallback(() => {
    if (shown?.more && isCurrent) readDownTo(shown.commits.length + 1, shown.query, shown);
  }, [shown, isCurrent, readDownTo]);

  /** Tells what the search in the field finds, now or once it is answered. */
  const whenFound = (tell: (found: PastCommits) => void) => {
    const wanted = typed.trim();
    if (wanted === "") return;
    if (shown?.query === wanted) tell(shown);
    else waiting.current = { query: wanted, tell };
  };

  return { shown, plain, whenFound, newest: plain?.commits[0]?.hash ?? null, failed, readMore, retry };
}
