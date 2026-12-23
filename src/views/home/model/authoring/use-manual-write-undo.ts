import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { editorHoldsText } from "@/entities/docs-vault";
import { folderNameOnDisk } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { hasUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { readStrictUtf8Text } from "@/shared/lib/vault-folder/strict-utf8-text";
import { useToast } from "@/shared/ui";
import { useCallback, useEffect, useRef } from "react";
import { type ManualFileWrite, type ManualWrite, planUndo, type UndoStep } from "./manual-write-undo";

type Vault = Pick<
  ReturnType<typeof useTopologyVaultReadModel>["vault"],
  "fileHandles" | "handle" | "saveDoc" | "createDoc" | "deleteDoc"
>;
type Translate = (key: string, values?: Record<string, string | number>) => string;

interface ManualWriteRequest {
  slug: string;
  /** A write that answers `false` changed nothing: no Undo is kept and no toast shows. */
  write: () => Promise<unknown>;
  /** The concept changed, as the person knows it once the write is undone: the Undo notice names it. */
  name: string;
  /** What the toast says; a function is read once the write is done. */
  message: string | (() => string);
  /** What the write left, when the caller knows it; a function is read once the write is done. */
  written?: string | null | (() => string | null);
  /** Another file the same write changes after `slug`; one Undo puts both back. */
  alsoSlug?: string;
}

/**
 * The newest write and the notice offering its Undo. They live beside the screen, not in it, so a
 * person who looks at another screen and comes back can still take the write back; a write names its
 * own folder, and Undo reads its files again before it touches them.
 */
const kept: { write: ManualWrite | null; count: number; undoToastId: string | null } = { write: null, count: 0, undoToastId: null };

/**
 * Keeps the bytes from before the most recent manual write beside the vault writer
 * (`useVaultDocWrites`), so its toast can offer Undo. Browser and app handles answer the same
 * `getFile()`, so both read and restore the same way.
 */
export function useManualWriteUndo({
  vault,
  folder,
  expectRemoval,
  toast,
  t,
}: {
  vault: Vault;
  folder: string | null;
  /** Says a document is about to leave because the person took its making back. */
  expectRemoval: (slug: string) => () => void;
  toast: ReturnType<typeof useToast>;
  t: Translate;
}) {
  const vaultRef = useRef(vault);
  const folderRef = useRef(folder);
  useEffect(() => {
    vaultRef.current = vault;
    folderRef.current = folder;
  });
  // Only the newest change can be undone, so only its toast may still offer Undo.
  const withdrawUndoToast = useCallback(() => {
    if (kept.undoToastId !== null) toast.dismiss(kept.undoToastId);
    kept.undoToastId = null;
  }, [toast]);

  // Undo never writes into another folder, so its offer does not follow the person there.
  useEffect(() => {
    if (folder !== null && kept.write && kept.write.folder !== folder) withdrawUndoToast();
  }, [folder, withdrawUndoToast]);

  /** The file's text, `null` when it is gone; one that is not UTF-8 rejects with `not-utf8`. */
  const readText = useCallback(async (slug: string): Promise<string | null> => {
    const handle = vaultRef.current.fileHandles.get(slug);
    if (!handle) return null;
    let file: File;
    try {
      file = await handle.getFile();
    } catch {
      return null;
    }
    return readStrictUtf8Text(file, `${slug}.md`);
  }, []);

  const undo = useCallback(
    async (id: number) => {
      const write = kept.write;
      if (!write || write.id !== id) {
        toast.show(t("manualWrite.undoNotLatest"), "info");
        return;
      }
      if (write.folder !== folderRef.current) {
        toast.show(t("manualWrite.undoOtherFolder"), "info");
        return;
      }
      const steps: { slug: string; step: UndoStep }[] = [];
      for (const file of [...write.files].reverse()) {
        // What was written is UTF-8, so a file that no longer is has changed since.
        const step = await readText(file.slug).then((current) => planUndo(file, current), () => "changed" as const);
        if (step === "changed") {
          toast.show(t("manualWrite.undoChanged"), "error");
          return;
        }
        // Words typed since, in the documents editor or in the concept's own panel, would go with the document.
        const { handle } = vaultRef.current;
        if (step.action === "delete" && (hasUnsavedText() || (handle && editorHoldsText(folderNameOnDisk(handle), file.slug)))) {
          toast.show(t("manualWrite.undoUnsaved"), "warning");
          return;
        }
        steps.push({ slug: file.slug, step });
      }
      const writer = vaultRef.current;
      try {
        for (const { slug, step } of steps) {
          if (step.action === "delete") {
            const removalFailed = expectRemoval(slug);
            await writer.deleteDoc(slug, { expectedText: step.written }).catch((error: unknown) => {
              removalFailed();
              throw error;
            });
          } else if (step.action === "create") await writer.createDoc(slug, step.content);
          else await writer.saveDoc(slug, step.content, { expectedText: step.written });
          write.files = write.files.filter((file) => file.slug !== slug);
        }
        kept.write = null;
        withdrawUndoToast();
        toast.show(t("manualWrite.undone", { name: write.name }), "info");
      } catch {
        // A file already put back is out of `write`, so another Undo tries only what is left.
        toast.show(t(write.files.length < steps.length ? "manualWrite.undoPartly" : "manualWrite.undoFailed"), "error");
      }
    },
    [expectRemoval, readText, t, toast, withdrawUndoToast],
  );

  const runManualWrite = useCallback(
    async ({ slug, name, write, message, written, alsoSlug }: ManualWriteRequest) => {
      // A file that is not UTF-8 is refused here, before its write: Undo would put back replacement characters.
      const before = await readText(slug);
      const alsoBefore = alsoSlug === undefined ? null : await readText(alsoSlug);
      withdrawUndoToast();
      if ((await write()) === false) return false;
      const after =
        typeof written === "function" ? written() : written !== undefined ? written : await readText(slug);
      kept.count += 1;
      const id = kept.count;
      const files: ManualFileWrite[] = [{ slug, before, after }];
      if (alsoSlug !== undefined) {
        const alsoAfter = await readText(alsoSlug);
        if (alsoAfter !== alsoBefore) files.push({ slug: alsoSlug, before: alsoBefore, after: alsoAfter });
      }
      kept.write = { id, name, folder: folderRef.current, files };
      kept.undoToastId = toast.show(typeof message === "function" ? message() : message, "success", { label: t("manualWrite.undo"), onClick: () => void undo(id) });
      return true;
    },
    [readText, t, toast, undo, withdrawUndoToast],
  );

  const undoLastManualWrite = useCallback(() => {
    const write = kept.write;
    if (!write) return false;
    void undo(write.id);
    return true;
  }, [undo]);

  return { runManualWrite, undoLastManualWrite } as const;
}
