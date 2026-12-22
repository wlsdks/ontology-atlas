import { useCallback, useMemo, useState } from "react";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { gitErrorMessage, gitSnapshot, type GitSnapshotResult } from "@/shared/lib/git/tauri-git";
import type { GitRemoteState } from "../lib/remote-state";
import type { FollowedStep, WorkbenchSelection } from "./use-workbench-selection";

const hasWords = (message: string) => message.trim() !== "";

export function useGitSnapshot({
  vaultPath,
  remoteState,
  refresh,
  failureLookup,
  setSelectionChoice,
  setSelectedPath,
  setFollowed,
}: {
  vaultPath: string | null;
  remoteState: GitRemoteState;
  refresh: () => Promise<void>;
  failureLookup: FailureLookup;
  setSelectionChoice: (next: WorkbenchSelection | null) => void;
  setSelectedPath: (path: string | null) => void;
  setFollowed: (next: FollowedStep | null) => void;
}) {
  const [confirming, setConfirmingState] = useState(false);
  const [pushOptIn, setPushOptIn] = useState(false);
  /*
   * The send opt-in belongs to one opened confirm: every close resets it, or a cancelled Push
   * would turn the next plain commit into commit-and-push.
   */
  const setConfirming = useCallback((open: boolean) => {
    setConfirmingState(open);
    if (!open) setPushOptIn(false);
  }, []);
  const [snapshotting, setSnapshotting] = useState(false);
  const [snapshotResult, setSnapshotResult] = useState<GitSnapshotResult | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const snapshotPushFailure = useMemo(() => {
    const push = snapshotResult?.push;
    // A send can succeed and still carry a message: the branch's tracking could not be set.
    if (!push || (push.pushed && !push.message)) return null;
    return push.message ? gitErrorMessage(push.message, failureLookup) : push.guidance;
  }, [snapshotResult, failureLookup]);

  /**
   * A commit subject the user wrote, so history can say why; an empty string means the
   * automatic subject, as `git_snapshot(message: Option<String>)` expects.
   */
  const [snapshotMessage, setSnapshotMessage] = useArrivalMemory<string>(vaultPath && `${vaultPath}:commit-message`, "", hasWords);

  const confirmSnapshot = useCallback(async () => {
    if (!vaultPath) return;
    setSnapshotting(true);
    setSnapshotError(null);
    try {
      const trimmed = snapshotMessage.trim();
      const result = await gitSnapshot(vaultPath, {
        push: pushOptIn,
        // Ticked on a branch `origin` has never seen, the send is its first: the hint beside
        // the tick says so, and it records where this branch goes from now on.
        ...(pushOptIn && remoteState === "never-sent" ? { setUpstream: true } : {}),
        ...(trimmed ? { message: trimmed } : {}),
      });
      setSnapshotResult(result);
      setConfirming(false);
      setSnapshotMessage("");
      setSelectionChoice(null);
      setSelectedPath(null);
      setFollowed(null);
      await refresh();
    } catch (error) {
      setSnapshotError(gitErrorMessage(error, failureLookup));
    } finally {
      setSnapshotting(false);
    }
  }, [
    vaultPath,
    setSnapshotMessage,
    pushOptIn,
    remoteState,
    snapshotMessage,
    refresh,
    failureLookup,
    setConfirming,
    setSelectionChoice,
    setSelectedPath,
    setFollowed,
  ]);

  return {
    confirming,
    setConfirming,
    pushOptIn,
    setPushOptIn,
    snapshotting,
    snapshotResult,
    snapshotError,
    snapshotPushFailure,
    snapshotMessage,
    setSnapshotMessage,
    confirmSnapshot,
  };
}
