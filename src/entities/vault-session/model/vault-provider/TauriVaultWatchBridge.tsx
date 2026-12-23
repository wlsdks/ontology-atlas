import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { parseVaultChangeBatch } from "@/shared/lib/vault-folder/vault-change-batch";
import { useLocalVaultActions, useLocalVaultState } from "./local-vault-context";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

/** How often the watcher is asked for again; Rust answers with the one it has unless that one failed. */
const RESTART_CHECK_MS = 60_000;

/** Under Tauri, keeps the Rust file watcher running and hands each `vault-changed` batch to `applyVaultChangeBatch`. Rust gives every note, source and image of a batch to the folder it holds and sends the page the rows that changed; the page reads only the hidden files a batch names. The callback goes through a ref so a reload does not resubscribe; a batch for another root (a late event from the folder just left) is dropped. */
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
    let watched: string | null = null;
    let listening = false;
    let unlisten: (() => void) | undefined;
    const start = async () => {
      try {
        watched = await invoke<string>("start_vault_watch", { rootPath });
        if (cancelled || listening) return;
        listening = true;
        const un = await listen<unknown>("vault-changed", (event) => {
          const batch = parseVaultChangeBatch(event.payload);
          const forThisFolder = batch.root === watched || (batch.rescan && batch.root === null);
          if (forThisFolder && handleRef.current) void applyRef.current(batch, handleRef.current);
        });
        if (cancelled) un();
        else unlisten = un;
      } catch (error) {
        // The slow poll and focus checks still keep the folder current; the log says why it is slower.
        reportWebviewError("unhandledrejection", error);
      }
    };
    const startAgain = () => {
      if (document.visibilityState === "visible") void start();
    };
    void start();
    window.addEventListener("focus", startAgain);
    const timer = setInterval(startAgain, RESTART_CHECK_MS);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", startAgain);
      clearInterval(timer);
      unlisten?.();
    };
  }, [status, rootPath]);

  return null;
}
