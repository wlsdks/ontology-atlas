import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { parseVaultChangeBatch } from "@/shared/lib/vault-folder/vault-change-batch";
import { useLocalVaultActions, useLocalVaultState } from "./local-vault-context";

/** Under Tauri, starts the Rust file watcher and hands each `vault-changed` batch to `applyVaultChangeBatch`, so the screen follows an agent's writes at the cost of the files that changed. The callback goes through a ref so a reload does not resubscribe; a batch for another root (a late event from the folder just left) is dropped. */
export function TauriVaultWatchBridge() {
  const { status, handle } = useLocalVaultState("status", "handle");
  const { applyVaultChangeBatch } = useLocalVaultActions();
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const applyRef = useRef(applyVaultChangeBatch);
  const handleRef = useRef(handle);
  useEffect(() => {
    applyRef.current = applyVaultChangeBatch;
    handleRef.current = handle;
  }, [applyVaultChangeBatch, handle]);

  useEffect(() => {
    if (status !== "loaded" || !rootPath) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const watched = await invoke<string>("start_vault_watch", { rootPath });
        const un = await listen<unknown>("vault-changed", (event) => {
          const batch = parseVaultChangeBatch(event.payload);
          const forThisFolder = batch.root === watched || (batch.rescan && batch.root === null);
          if (forThisFolder && handleRef.current) void applyRef.current(batch, handleRef.current);
        });
        if (cancelled) un();
        else unlisten = un;
      } catch {
        /* The slow poll and focus checks still keep the folder current. */
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [status, rootPath]);

  return null;
}
