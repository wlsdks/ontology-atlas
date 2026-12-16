import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import {
  gitErrorMessage,
  type GitChangeEntry,
  type GitCommitInfo,
} from "@/shared/lib/git/tauri-git";
import type { NativeErrorLookup } from "@/shared/lib/desktop-shell/native-error";
import { describeRemoteState } from "../lib/remote-state";
import {
  HISTORY_PAGE,
  NO_CHANGE_COUNTS,
  readGitHistoryPage,
  readGitWorkspace,
  type GitWorkspaceMemory,
  type GitWorkspaceRead,
} from "./git-workspace-read";
import { publishUncommittedCount } from "./use-uncommitted-count";

/* Stable empty values, so callers' `useMemo` dependencies do not change every render. */
const NO_CHANGES: readonly GitChangeEntry[] = [];
const NO_HISTORY: readonly GitCommitInfo[] = [];

export function useGitWorkspace({
  vaultPath,
  nativeErrors,
}: {
  vaultPath: string | null;
  nativeErrors: NativeErrorLookup;
}) {
  /*
   * One workspace read remembered across route changes, so a return arrival skips the loading
   * skeleton; status, diff and history come from the same read. Keyed on the vault path;
   * `refresh()` still runs on every mount.
   */
  const [workspace, rememberWorkspace] = useArrivalMemory<GitWorkspaceMemory | null>(
    vaultPath ? `atlas-git-workspace:${vaultPath}` : null,
    null,
  );
  const status = workspace?.read.status ?? null;
  /**
   * `git_set_remote` just answered ok while the status read is in flight: the location line
   * says "never sent" from the notice's frame, and the read ends it. Kept apart from the
   * remembered read, which is one moment's facts.
   */
  const [originJustSaved, setOriginJustSaved] = useState(false);
  const remoteState = describeRemoteState(
    originJustSaved && status ? { ...status, hasOrigin: true } : status,
  );
  const currentBranch = status?.branch ?? "";
  const changes = workspace?.read.changes ?? NO_CHANGES;
  /* The predicted subject and the counts arrive in the list's own reply: empty until it answers. */
  const predictedSubject = workspace?.read.summary ?? "";
  const statusCounts = workspace?.read.counts ?? NO_CHANGE_COUNTS;
  const diffText = workspace?.read.diffText ?? "";
  const diffTooLarge = workspace?.read.diffTooLarge ?? false;
  const history = workspace?.read.history ?? NO_HISTORY;
  const historyHasMore = workspace?.read.historyHasMore ?? false;
  /*
   * How many steps the person has opened. Remembered per folder like the read itself, so a
   * return trip keeps the depth rather than folding the list back to ten.
   */
  const [historyLimit, setHistoryLimit] = useArrivalMemory<number>(
    vaultPath ? `atlas-git-history-limit:${vaultPath}` : null,
    HISTORY_PAGE,
  );
  const currentHistoryLimit = useEffectEvent(() => historyLimit);
  const historyNowMs = workspace?.referenceMs ?? 0;
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadErrorText, setLoadErrorText] = useState<string | null>(null);

  const applyWorkspaceRead = useCallback(
    (next: GitWorkspaceRead) => {
      setLoadErrorText(null);
      rememberWorkspace({ read: next, referenceMs: Date.now() });
      if (vaultPath) publishUncommittedCount(vaultPath, next.changes.length);
      setLoadState("ready");
    },
    [rememberWorkspace, vaultPath],
  );
  const reportWorkspaceReadFailure = useCallback((error: unknown) => {
    setLoadErrorText(gitErrorMessage(error, nativeErrors));
    setLoadState("error");
  }, [nativeErrors]);
  /*
   * Reads overlap — the watcher, a commit and a click may each start one — and git answers
   * in any order. Only the newest read may land: a status from before a commit arriving
   * after the commit's own read would put the old count back.
   */
  const readSeqRef = useRef(0);
  // Read-only queries (status/diff/history) only — a write (git_snapshot) never happens here.
  const refresh = useCallback(async () => {
    if (!vaultPath) return;
    const seq = ++readSeqRef.current;
    const limit = historyLimit;
    try {
      const next = await readGitWorkspace(vaultPath, limit);
      if (seq !== readSeqRef.current) return;
      if (next) applyWorkspaceRead(next);
    } catch (error) {
      if (seq !== readSeqRef.current) return;
      reportWorkspaceReadFailure(error);
    }
  }, [applyWorkspaceRead, historyLimit, reportWorkspaceReadFailure, vaultPath]);
  const applyInitialWorkspaceRead = useEffectEvent((next: GitWorkspaceRead) => {
    applyWorkspaceRead(next);
  });
  const reportInitialWorkspaceReadFailure = useEffectEvent((error: unknown) => {
    reportWorkspaceReadFailure(error);
  });

  useEffect(() => {
    if (!vaultPath) return;
    let cancelled = false;
    const seq = ++readSeqRef.current;
    const limit = currentHistoryLimit();
    void readGitWorkspace(vaultPath, limit)
      .then((next) => {
        if (!cancelled && seq === readSeqRef.current && next) applyInitialWorkspaceRead(next);
      })
      .catch((error) => {
        if (!cancelled && seq === readSeqRef.current) reportInitialWorkspaceReadFailure(error);
      });
    return () => {
      cancelled = true;
    };
  }, [vaultPath]);

  /**
   * Older steps, one page at a time. The click only raises the depth; the effect below reads
   * the page. Only history is re-read — the status and the diff on screen are still true, and
   * asking for them again would only give the list a reason to blink.
   */
  const loadMoreHistory = useCallback(() => {
    setHistoryLimit(historyLimit + HISTORY_PAGE);
  }, [historyLimit, setHistoryLimit]);
  /**
   * A step a document's history named that the list has not read yet. While set, each landed
   * page is checked for it and the next page is read until it appears.
   */
  const [jumpHash, setJumpHash] = useState<string | null>(null);
  const landHistoryPage = useEffectEvent((page: { history: GitCommitInfo[]; historyHasMore: boolean }) => {
    if (!workspace) return;
    rememberWorkspace({ read: { ...workspace.read, ...page }, referenceMs: Date.now() });
    if (jumpHash === null) return;
    if (page.history.some((commit) => commit.hash === jumpHash) || !page.historyHasMore) {
      setJumpHash(null);
      return;
    }
    setHistoryLimit(historyLimit + HISTORY_PAGE);
  });
  const reportHistoryPageFailure = useEffectEvent((error: unknown) => {
    reportWorkspaceReadFailure(error);
  });
  /*
   * "The list is shorter than the depth asked for, and git has more" is exactly the window in
   * which a page is being read — so it is also the button's busy state, with no second
   * variable to fall out of step.
   */
  const historyShort = Boolean(workspace) && historyHasMore && history.length < historyLimit;
  useEffect(() => {
    if (!vaultPath || !historyShort) return;
    let cancelled = false;
    void readGitHistoryPage(vaultPath, historyLimit)
      .then((page) => {
        if (!cancelled) landHistoryPage(page);
      })
      .catch((error) => {
        if (!cancelled) reportHistoryPageFailure(error);
      });
    return () => {
      cancelled = true;
    };
  }, [vaultPath, historyLimit, historyShort]);

  return {
    status,
    remoteState,
    setOriginJustSaved,
    currentBranch,
    changes,
    predictedSubject,
    statusCounts,
    diffText,
    diffTooLarge,
    history,
    historyHasMore,
    historyLimit,
    setHistoryLimit,
    historyNowMs,
    loadState,
    loadErrorText,
    refresh,
    loadMoreHistory,
    setJumpHash,
    historyShort,
  };
}
