import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useLocalVaultState } from "./local-vault-context";

/** A commit made in a terminal shows within two of these: the round that finds it, and one of rest. */
const CHECK_MS = 1_500;

/**
 * Under Tauri, has Git looked at again soon after a commit, a checkout or a pull made elsewhere. It
 * changes no note, so no `vault-changed` tells of it. A rebase moves history many times over: one look
 * follows the last. A hidden window asks nothing, and `git-look.ts` looks when it returns.
 */
export function TauriVaultHistoryBridge() {
  const { status, handle } = useLocalVaultState("status", "handle");
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;

  useEffect(() => {
    if (status !== "loaded" || !rootPath) return;
    let left = false;
    let asking = false;
    let looked: string | null = null;
    let last: string | null = null;
    const check = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      // eslint-disable-next-line no-restricted-syntax -- unread is no news, and the look each minute still catches a move
      const stamp = await invoke<string | null>("vault_history_stamp", { rootPath }).catch(() => null);
      asking = false;
      if (left || stamp === null) return;
      if (looked === null) looked = stamp;
      else if (stamp !== looked && stamp === last) {
        looked = stamp;
        lookAtGitAgain();
      }
      last = stamp;
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [status, rootPath]);

  return null;
}
