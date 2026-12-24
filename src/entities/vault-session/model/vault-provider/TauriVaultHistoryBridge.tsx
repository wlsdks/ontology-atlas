import { useEffect, useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useLiveFact } from "@/shared/lib/live-fact/use-live-fact";
import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useLocalVaultState } from "./local-vault-context";

/** A commit made in a terminal shows within two of these: the round that finds it, and one of rest. */
const CHECK_MS = 1_500;

/** Reads where history stands once two rounds in a row found it there, so a rebase is one move and not one a step. */
function historyAtRest(rootPath: string) {
  let last: string | null = null;
  let rested: string | null = null;
  return async () => {
    const stamp = await invoke<string | null>("vault_history_stamp", { rootPath });
    if (stamp !== null && (rested === null || stamp === last)) rested = stamp;
    last = stamp ?? last;
    return rested;
  };
}

/**
 * Under Tauri, has Git looked at again soon after a commit, a checkout or a pull made elsewhere. It
 * changes no note, so no `vault-changed` tells of it. A rebase moves history many times over: one look
 * follows the last. A hidden window asks nothing, and `git-look.ts` looks when it returns.
 */
export function TauriVaultHistoryBridge() {
  const { status, handle } = useLocalVaultState("status", "handle");
  const rootPath = status === "loaded" && handle ? getTauriVaultRootPath(handle) ?? null : null;
  const read = useMemo(() => historyAtRest(rootPath ?? ""), [rootPath]);
  const { value: stamp } = useLiveFact(rootPath === null ? null : { name: "history", repository: rootPath, everyMs: CHECK_MS }, read);

  const looked = useRef<{ rootPath: string; stamp: string } | null>(null);
  useEffect(() => {
    if (rootPath === null || !stamp) return;
    const isMoved = looked.current?.rootPath === rootPath && looked.current.stamp !== stamp;
    looked.current = { rootPath, stamp };
    if (isMoved) lookAtGitAgain();
  }, [rootPath, stamp]);

  return null;
}
