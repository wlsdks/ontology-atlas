import { useCallback, useState } from "react";
import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { gitErrorMessage, gitInit } from "@/shared/lib/git/tauri-git";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";

const INIT_CLI_COMMAND = "git init";

export function useGitInit({
  vaultPath,
  refresh,
  failureLookup,
}: {
  vaultPath: string | null;
  refresh: () => Promise<unknown>;
  failureLookup: FailureLookup;
}) {
  const [initRunning, setInitRunning] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  /** A copy reports success and failure (`useCopyFeedback`), since clipboard access can be denied silently. */
  const { state: initCopyState, copy: copyInitCommandText } = useCopyFeedback();
  const copyInitCommand = useCallback(
    () => void copyInitCommandText(INIT_CLI_COMMAND),
    [copyInitCommandText],
  );

  /**
   * Start recording, only from a button's onClick, never from mount, focus or refresh (trust
   * charter). Init does not chain into a commit.
   */
  const startTracking = useCallback(async () => {
    if (!vaultPath) return;
    setInitRunning(true);
    setInitError(null);
    try {
      await gitInit(vaultPath);
      await refresh();
    } catch (error) {
      setInitError(gitErrorMessage(error, failureLookup));
    } finally {
      setInitRunning(false);
    }
  }, [vaultPath, refresh, failureLookup]);

  return { initRunning, initError, initCopyState, copyInitCommand, startTracking };
}
