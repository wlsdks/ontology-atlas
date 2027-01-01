import { useCallback, useEffect, useRef, useState } from "react";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { gitHeldTexts, gitPutBack } from "@/shared/lib/git/repository/discard";
import { gitRestoreFile, type GitRestoreOver } from "@/shared/lib/git/tauri-git";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { overAgreed, putBackOf, type RestoreSaid, type UnheldQuestion } from "./restore-said";
import type { FollowedStep, WorkbenchSelection } from "./use-workbench-selection";

export type RestoreDocument = (
  relativePath: string,
  source: string,
  others: number,
  over: Exclude<GitRestoreOver, { unheld: unknown }>,
) => Promise<boolean>;

/**
 * Put one document back: `HEAD` discards its uncommitted changes, a hash restores that commit's
 * version. Only from a confirm button. Rust holds the text it replaces until Atlas closes; where it
 * has no room, nothing changes until the person agrees to where the text goes.
 */
export function useGitRestore({
  vaultPath,
  refresh,
  setSelectionChoice,
  setSelectedPath,
  setJumpHash,
  setFollowed,
}: {
  vaultPath: string | null;
  refresh: () => Promise<void>;
  setSelectionChoice: (next: WorkbenchSelection | null) => void;
  setSelectedPath: (path: string | null) => void;
  setJumpHash: (hash: string | null) => void;
  setFollowed: (next: FollowedStep | null) => void;
}) {
  const [restoreBusy, setRestoreBusy] = useState(false);
  const isBusy = useRef(false);
  const [unheld, setUnheld] = useState<UnheldQuestion | null>(null);
  const [restoreSaid, setRestoreSaid] = useArrivalMemory<RestoreSaid | null>(vaultPath && `${vaultPath}:git-restore-said`, null);
  const saidNow = useLatestRef(restoreSaid);

  // On arrival the text may have come back among the changes.
  useEffect(() => {
    const said = saidNow.current;
    const number = putBackOf(said);
    if (!vaultPath || number === null) return;
    void gitHeldTexts(vaultPath)
      .then((held) => {
        const isHeld = held.some((act) => act.putBack === number);
        if (!isHeld && saidNow.current === said) setRestoreSaid(null);
      })
      .catch((error: unknown) => reportWebviewError("unhandledrejection", error));
  }, [vaultPath, saidNow, setRestoreSaid]);

  const alone = useCallback(
    async (act: () => Promise<boolean>): Promise<boolean> => {
      if (isBusy.current) return false;
      isBusy.current = true;
      setRestoreBusy(true);
      try {
        return await act();
      } catch (error) {
        setRestoreSaid({ kind: "failed", error });
        // The refusal may be a document that changed: the page shows what it is now.
        await refresh();
        return false;
      } finally {
        isBusy.current = false;
        setRestoreBusy(false);
      }
    },
    [refresh, setRestoreSaid],
  );

  const showPending = useCallback(
    (path: string) => {
      setSelectionChoice({ kind: "pending" });
      setSelectedPath(path);
      setJumpHash(null);
      setFollowed(null);
    },
    [setSelectionChoice, setSelectedPath, setJumpHash, setFollowed],
  );

  const restoreDocument = useCallback<RestoreDocument>(
    (relativePath, source, others, over) =>
      alone(async () => {
        if (!vaultPath) return false;
        setRestoreSaid(null);
        const agreed = unheld?.path === relativePath && unheld.source === source ? unheld.goes : null;
        const result = await gitRestoreFile(vaultPath, relativePath, source, overAgreed(over, agreed));
        if (!result) return false;
        if (result.state === "noRoom") {
          setUnheld({ path: relativePath, source, goes: result.goes });
          return false;
        }
        setUnheld(null);
        const { path } = result;
        const isDiscard = source === "HEAD";
        setRestoreSaid({ kind: "done", path, isDiscard, wasDeleted: over === "deleted", others, result });
        if (isDiscard) {
          // A discarded document leaves the pending list; keeping it chosen would point at nothing.
          setSelectedPath(null);
        } else if (result.restored && result.uncommitted) {
          showPending(path);
        }
        await refresh();
        return true;
      }),
    [vaultPath, unheld, alone, refresh, setRestoreSaid, setSelectedPath, showPending],
  );

  const putBackDocument = useCallback(async () => {
    const said = restoreSaid;
    const putBack = putBackOf(said);
    if (!vaultPath || putBack === null || said?.kind === "failed" || !said) return;
    const { path } = said;
    await alone(async () => {
      const answer = await gitPutBack(vaultPath, putBack);
      if (!answer) return false;
      if (answer.state !== "back") {
        setRestoreSaid({ kind: "notBack", path, putBack, why: answer });
      } else if (said.kind === "done" && said.wasDeleted) {
        setRestoreSaid(null);
      } else {
        setRestoreSaid({ kind: "back", path, unstaged: answer.unstaged });
        showPending(path);
      }
      await refresh();
      return answer.state === "back";
    });
  }, [vaultPath, alone, refresh, restoreSaid, setRestoreSaid, showPending]);

  /** The person turned to another step or document: a line that offers nothing more is about what they left. */
  const moveOn = useCallback(() => {
    if (saidNow.current && putBackOf(saidNow.current) === null) setRestoreSaid(null);
  }, [saidNow, setRestoreSaid]);

  return { moveOn, restoreBusy, restoreSaid, unheld, restoreDocument, putBackDocument };
}
