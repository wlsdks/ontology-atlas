import { useCallback, useState } from "react";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { gitErrorMessage, gitRestoreFile, type GitRestoreOver } from "@/shared/lib/git/tauri-git";
import type { Translator } from "../lib/translator";
import type { FollowedStep, WorkbenchSelection } from "./use-workbench-selection";

export function useGitRestore({
  vaultPath,
  t,
  refresh,
  failureLookup,
  setSelectionChoice,
  setSelectedPath,
  setJumpHash,
  setFollowed,
}: {
  vaultPath: string | null;
  t: Translator;
  refresh: () => Promise<void>;
  failureLookup: FailureLookup;
  setSelectionChoice: (next: WorkbenchSelection | null) => void;
  setSelectedPath: (path: string | null) => void;
  setJumpHash: (hash: string | null) => void;
  setFollowed: (next: FollowedStep | null) => void;
}) {
  /**
   * Put one document back: `HEAD` discards its uncommitted changes, a hash restores that
   * commit's version, uncommitted unless it is the last committed text. Only from a confirm
   * button; Rust touches only the named path and refuses what the vault's identity rules would not survive.
   */
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const restoreDocument = useCallback(
    async (relativePath: string, source: string, others: number, over: GitRestoreOver): Promise<boolean> => {
      if (!vaultPath) return false;
      setRestoreBusy(true);
      setRestoreError(null);
      setRestoreNotice(null);
      try {
        const result = await gitRestoreFile(vaultPath, relativePath, source, over);
        const path = result?.path ?? relativePath;
        const discard = source === "HEAD";
        if (!discard && result?.restored === false) {
          setRestoreNotice(t("restoreSame", { path }));
          await refresh();
          return true;
        }
        const committedText = !discard && result?.uncommitted === false;
        const done = discard
          ? t("discardDone", { path })
          : t(committedText ? "restoreDoneCommitted" : "restoreDone", { path });
        const rest =
          others > 0
            ? ` ${discard ? t("discardConfirmOthers", { count: others }) : t("restoreDoneOthers", { count: others })}`
            : "";
        setRestoreNotice(`${done}${rest}`);
        if (discard) {
          // A discarded document leaves the pending list; keeping it chosen would point at nothing.
          setSelectedPath(null);
        } else if (!committedText) {
          setSelectionChoice({ kind: "pending" });
          setSelectedPath(path);
          setJumpHash(null);
          setFollowed(null);
        }
        await refresh();
        return true;
      } catch (error) {
        setRestoreError(`${gitErrorMessage(error, failureLookup)} ${t("restoreFailedSafe")}`);
        // The refusal may be a document that changed: the page shows what it is now.
        await refresh();
        return false;
      } finally {
        setRestoreBusy(false);
      }
    },
    [vaultPath, t, refresh, failureLookup, setSelectionChoice, setSelectedPath, setJumpHash, setFollowed],
  );

  return { restoreBusy, restoreNotice, restoreError, restoreDocument };
}
