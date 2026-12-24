import { useCallback, useState } from "react";
import { useTranslations } from "use-intl";

import { editorHoldsText } from "@/entities/docs-vault";
import { useLocalVaultActions, useLocalVaultState, VaultConflictError } from "@/entities/vault-session";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { hasUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { folderNameOnDisk } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { isNotFoundError } from "@/shared/lib/vault-folder/not-found";
import { withoutByteOrderMark } from "@/shared/lib/vault-folder/strict-utf8-text";
import { useToast } from "@/shared/ui/toast/toast";

/** A file the import made, with the exact text it wrote there. */
export interface ImportedFile {
  slug: string;
  content: string;
}

/** The import's toast, so the row's Undo takes it away too, even after Settings closed and opened again. */
const IMPORTED_OFFER = "concepts-imported";

/** Imports being taken back right now, outside the component since the toast outlives Settings. */
const undoing = new Set<readonly ImportedFile[]>();

/**
 * Offers to take an import back: the files it made and nothing else. One that no longer holds what
 * the import wrote is the person's or an agent's by now and stays, and so does its count in the
 * notice. `undoable` is the import this screen made last, until it is taken back.
 */
export function useImportUndo() {
  const t = useTranslations("ontologyBlocks");
  const toast = useToast();
  const { handle } = useLocalVaultState("handle");
  const { deleteDoc, refresh } = useLocalVaultActions();
  const [last, setLast] = useState<{ handle: FileSystemDirectoryHandle | null; files: readonly ImportedFile[] } | null>(null);

  /** A function of its own name, since the notice of a half-done undo calls it again. */
  const undo = useCallback(
    async function takeBack(files: readonly ImportedFile[]): Promise<void> {
      if (undoing.has(files)) return;
      const again = { label: t("undo"), onClick: () => void takeBack(files), undoes: true };
      if (hasUnsavedText() || (handle && files.some(({ slug }) => editorHoldsText(folderNameOnDisk(handle), slug)))) {
        toast.show(t("undoUnsaved"), "warning", again, { offer: IMPORTED_OFFER });
        return;
      }
      undoing.add(files);
      toast.dismiss(IMPORTED_OFFER);
      let changed = 0;
      const left: ImportedFile[] = [];
      for (const { slug, content } of [...files].reverse()) {
        try {
          await deleteDoc(slug, { expectedText: withoutByteOrderMark(content) }, { skipRefresh: true });
        } catch (error) {
          if (isNotFoundError(error)) continue;
          if (error instanceof VaultConflictError) changed += 1;
          else {
            reportWebviewError("unhandledrejection", error);
            left.unshift({ slug, content });
          }
        }
      }
      const removed = files.length - changed - left.length;
      if (removed > 0) await refresh().catch((error: unknown) => reportWebviewError("unhandledrejection", error));
      undoing.delete(files);
      if (left.length > 0) {
        setLast({ handle, files: left });
        toast.show(t("undoFailed", { count: left.length }), "error", { label: t("undo"), onClick: () => void takeBack(left), undoes: true }, { offer: IMPORTED_OFFER });
        return;
      }
      setLast(null);
      if (changed > 0) toast.show(t("undoneExceptChanged", { count: removed, changed }), "warning");
      else toast.show(t("undone", { count: removed }), "success");
    },
    [deleteDoc, handle, refresh, t, toast],
  );

  const offer = useCallback(
    (files: readonly ImportedFile[]) => {
      setLast({ handle, files });
      toast.show(t("importDone", { count: files.length }), "success", { label: t("undo"), onClick: () => void undo(files), undoes: true }, { offer: IMPORTED_OFFER });
    },
    [handle, t, toast, undo],
  );

  return { undoable: last && last.handle === handle ? last.files : null, offer, undo };
}
