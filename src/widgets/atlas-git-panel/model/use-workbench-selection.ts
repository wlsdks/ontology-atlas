import { useCallback } from "react";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import type { GitCommitInfo } from "@/shared/lib/git/tauri-git";
import { HISTORY_PAGE } from "./git-workspace-read";
import type { DocumentFollow } from "../lib/document-follow";

export type WorkbenchSelection = { kind: "pending" } | { kind: "commit"; hash: string } | { kind: "remote" };

export type FollowedStep = DocumentFollow & { hash: string };

/** What a person had open here, remembered per folder so leaving the screen and coming back finds it. */
export function useWorkbenchSelection({
  vaultPath,
  history,
  historyHasMore,
  historyShort,
  historyLimit,
  setHistoryLimit,
  setJumpHash,
  hasChanges,
  hasRemoteOnly,
}: {
  vaultPath: string;
  history: readonly GitCommitInfo[];
  historyHasMore: boolean;
  historyShort: boolean;
  historyLimit: number;
  setHistoryLimit: (next: number) => void;
  setJumpHash: (hash: string | null) => void;
  hasChanges: boolean;
  /** Commits wait on the upstream, so the remote stretch has a row to select. */
  hasRemoteOnly: boolean;
}) {
  const [focusedConceptId, setFocusedConceptId] = useArrivalMemory<string | null>(`${vaultPath}:git-concept`, null);
  /*
   * The workbench selection, instead of tabs: the list's position already separates
   * uncommitted from committed. `null` lets `selection` below decide from state.
   */
  const [selectionChoice, setSelectionChoice] = useArrivalMemory<WorkbenchSelection | null>(
    `${vaultPath}:git-selection`,
    null,
  );

  const [selectedPath, setSelectedPath] = useArrivalMemory<string | null>(`${vaultPath}:git-document`, null);
  /**
   * The document a jump from its own history is following, and the step it jumped to. Only that
   * step's detail reads it (`CommitDetail`'s `follow`); any other selection ends it.
   */
  const [followed, setFollowed] = useArrivalMemory<FollowedStep | null>(`${vaultPath}:git-followed`, null);
  /**
   * Jump to a step named by a document's history, reading further pages until its row exists.
   * The focused concept and the document's path go with the jump, or the step would open, and
   * aim its restore door, at its first document instead of the followed one.
   */
  const jumpToCommit = useCallback(
    (hash: string, follow: DocumentFollow) => {
      setSelectionChoice({ kind: "commit", hash });
      setFollowed({ ...follow, hash });
      if (follow.conceptId) setFocusedConceptId(follow.conceptId);
      const loaded = history.some((commit) => commit.hash === hash);
      setJumpHash(loaded ? null : hash);
      if (!loaded && historyHasMore && !historyShort) setHistoryLimit(historyLimit + HISTORY_PAGE);
    },
    [history, historyHasMore, historyShort, historyLimit, setHistoryLimit, setJumpHash, setSelectionChoice, setFollowed, setFocusedConceptId],
  );
  const selectStep = useCallback((next: WorkbenchSelection) => {
    setSelectionChoice(next);
    setJumpHash(null);
    setFollowed(null);
  }, [setSelectionChoice, setFollowed, setJumpHash]);

  /*
   * Default: the first changed document while anything is edited, else the newest commit, so the
   * reader is never empty. A choice whose row is gone falls back: the remote stretch
   * after a Pull, the last change after Discard.
   */
  const isGone =
    (selectionChoice?.kind === "remote" && !hasRemoteOnly) || (selectionChoice?.kind === "pending" && !hasChanges);
  const choice = isGone ? null : selectionChoice;
  const selection: WorkbenchSelection =
    choice ??
    (hasChanges
      ? { kind: "pending" }
      : history.length > 0
        ? { kind: "commit", hash: history[0].hash }
        : { kind: "pending" });

  return {
    selection,
    selectStep,
    jumpToCommit,
    followed,
    setFollowed,
    setSelectionChoice,
    selectedPath,
    setSelectedPath,
    focusedConceptId,
    setFocusedConceptId,
  };
}
