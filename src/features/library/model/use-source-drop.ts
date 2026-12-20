import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { readSourceCopy, subscribeSourceCopy, type SourceCopyJob } from "../lib/sources/add-sources";
import type { NoteVaultPick } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";
import {
  armTauriSourceDrop,
  subscribeTauriSourceDrop,
} from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";

import {
  requestFromNativeOffer,
  requestHasNews,
  type CopyRequest,
} from "../lib/sources/source-drop";

/** The running or last copy of this folder, from the store that outlives the stage. */
export function useSourceCopy(scope: string): SourceCopyJob | null {
  return useSyncExternalStore(
    subscribeSourceCopy,
    () => readSourceCopy(scope),
    () => null,
  );
}

/**
 * Drops anywhere on the window while the stage is on screen. Rust takes the paths from the native
 * drop and offers them; the page only hears what was offered. Without a native folder path there
 * is no Rust to offer, so nothing is armed and `over` stays false. A dropped note vault is offered
 * for its confirm instead of copied.
 */
export function useSourceDrop({
  nativeRootPath,
  onRequest,
  onNoteVault,
}: {
  nativeRootPath: string | null;
  onRequest: (request: CopyRequest) => void;
  /** Without it a dropped note vault is heard and dropped: only the Library's empty stage offers its confirm. */
  onNoteVault?: (vault: NoteVaultPick) => void;
}): { over: boolean } {
  const [over, setOver] = useState(false);
  const latest = useRef({ onRequest, onNoteVault });
  useEffect(() => {
    latest.current = { onRequest, onNoteVault };
  }, [onRequest, onNoteVault]);

  useEffect(() => {
    if (!nativeRootPath) return;
    // Nothing here waits on arming; a refused one leaves drops unheard and reaches the app log.
    void armTauriSourceDrop(true);
    const unsubscribe = subscribeTauriSourceDrop((event) => {
      if (event.phase === "over") setOver(true);
      else if (event.phase === "leave") setOver(false);
      else if (event.phase === "offered") {
        setOver(false);
        const request = requestFromNativeOffer(nativeRootPath, event.offer);
        if (requestHasNews(request)) latest.current.onRequest(request);
      } else if (event.phase === "noteVault") {
        setOver(false);
        latest.current.onNoteVault?.(event.vault);
      }
    });
    return () => {
      unsubscribe?.();
      void armTauriSourceDrop(false);
    };
  }, [nativeRootPath]);

  return { over };
}
