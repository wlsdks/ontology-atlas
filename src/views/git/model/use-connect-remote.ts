import { useCallback, useState } from "react";
import { useTranslations } from "use-intl";

import type { FailureLookup } from "@/shared/lib/failures/failure-code";
import { gitErrorMessage, gitSetRemote } from "@/shared/lib/git/tauri-git";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

import type { RepositoryState } from "./use-repository-state";

/** Registering a remote's address, or another one for it: it stores the address and never sends; sending is its own press. */
export function useConnectRemote({
  vaultPath,
  refresh,
  failureLookup,
  onConnected,
  hasAddress,
}: {
  vaultPath: string | null;
  /** Another address takes the place of one there is. */
  hasAddress: boolean;
  refresh: () => Promise<RepositoryState | null>;
  failureLookup: FailureLookup;
  onConnected: (text: string, now: RepositoryState | null) => void;
}) {
  const t = useTranslations("atlasGit");
  const [open, setOpen] = useArrivalMemory(vaultPath && `${vaultPath}:git-connect`, false);
  const [url, setUrl] = useArrivalMemory(vaultPath && `${vaultPath}:git-connect-url`, "", (typed) => typed.trim() !== "");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(async () => {
    if (!vaultPath) return;
    setRunning(true);
    setError(null);
    try {
      const saved = await gitSetRemote(vaultPath, url);
      if (saved) {
        const now = await refresh();
        setUrl("");
        setOpen(false);
        const hasCommits = now?.status.branch && now.status.headHash ? "yes" : "no";
        onConnected(saved.replaced ? t("remoteReplaced", { previous: saved.replaced }) : hasAddress ? t("remoteReplacedUnread") : t("remoteSaved", { hasCommits }), now);
      }
    } catch (failure) {
      setError(gitErrorMessage(failure, failureLookup));
    } finally {
      setRunning(false);
    }
  }, [vaultPath, url, refresh, failureLookup, onConnected, hasAddress, setOpen, setUrl, t]);

  return {
    open,
    setOpen,
    url,
    setUrl,
    running,
    error,
    submit,
    /** Opens the form over the address there is, of which a typo needs one letter. */
    change: (address: string) => {
      setError(null);
      setUrl(address);
      setOpen(true);
    },
    /** What was typed over an address is no draft of a new remote. */
    cancelChange: () => {
      setError(null);
      setUrl("");
      setOpen(false);
    },
  };
}
