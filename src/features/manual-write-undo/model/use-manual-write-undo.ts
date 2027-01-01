import { editorHoldsText } from "@/entities/docs-vault";
import { fileAt, type LocalVaultActions, type LocalVaultState } from "@/entities/vault-session";
import { folderPathOnDisk } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { withinAppWriteWindow } from "@/shared/lib/edit-provenance/app-write-windows";
import { hasUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { CodedFailure } from "@/shared/lib/failures/failure-code";
import { versionOf } from "@/shared/lib/vault-folder/checked-save";
import { withoutByteOrderMark } from "@/shared/lib/vault-folder/strict-utf8-text";
import { newestUndoBox, pressNewestUndo, useToast } from "@/shared/ui";
import { documentNotice } from "@/shared/ui/toast/document-notice";
import { useCallback, useEffect, useRef } from "react";
import { deadline } from "@/shared/lib/scheduling/delays";
import { type ChosenConcept, type ManualFileWrite, type ManualWrite, planUndo, type UndoStep } from "./manual-write-undo";

type Vault = Pick<LocalVaultState, "fileHandles" | "handle"> & Pick<LocalVaultActions, "saveDoc" | "createDoc" | "deleteDoc">;
type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * Writes one file and answers what it left there: the exact text, `null` for a file it took away, or
 * `false` when it changed nothing. Undo is checked against this answer. A read of the file afterwards
 * could hold an agent's words too, and Undo would erase them as ours.
 */
type FileWrite = () => Promise<string | null | false>;

interface ManualWriteRequest {
  slug: string;
  /** One that changed nothing keeps no Undo and shows no toast. */
  write: FileWrite;
  /** The concept changed, as the person knows it once the write is undone: the Undo notice names it. */
  name: string;
  /** What the toast says; a function is read once the write is done. */
  message: string | (() => string);
  /** The concept the write takes away while it is chosen: Undo chooses it again, on either screen. */
  chosen?: ChosenConcept;
  /** A second file, written once the first is; one Undo puts both back. */
  also?: { slug: string; write: FileWrite };
}

/** A file's exact text as an edit states it, which leaves out the byte order mark the writer keeps. */
const asEdited = (exact: string | null): string | null => (exact === null ? null : withoutByteOrderMark(exact));

/** Hand edits still on their way, from the press that asked for one until its notice shows or it fails. */
const onTheirWay = new Set<Promise<unknown>>();

/** Whether a hand edit is still being written, so an Undo pressed now belongs to it. */
export const handEditOnItsWay = (): boolean => onTheirWay.size > 0;

/** Runs one hand edit from its press on, so Undo can wait for it before anything of it is written. */
export function trackHandEdit<T>(edit: Promise<T>): Promise<T> {
  const settled: Promise<void> = Promise.allSettled([edit]).then(() => void onTheirWay.delete(settled));
  onTheirWay.add(settled);
  return edit;
}

async function handEditsLanded(): Promise<void> {
  while (onTheirWay.size > 0) await Promise.all(onTheirWay);
}

/** How long Undo waits for the open folder to show the write it takes back; past it, it reads what is there. */
const FOLDER_SHOWS_WRITE_MS = 2000;

/**
 * The newest write and the notice offering its Undo. They live beside the screen, not in it, so a
 * person who looks at another screen and comes back can still take the write back; a write names its
 * own folder, and Undo reads its files again before it touches them.
 */
const kept: { write: ManualWrite | null; count: number; undoToastId: string | null; undoing: number | null } = { write: null, count: 0, undoToastId: null, undoing: null };

/**
 * Keeps the bytes from before the most recent manual write beside the vault writer
 * (`useVaultDocWrites`), so its toast can offer Undo. Browser and app handles answer the same
 * `getFile()`, so both read and restore the same way.
 */
export function useManualWriteUndo({
  vault,
  folder,
  expectRemoval,
  chooseAgain,
  toast,
  t,
}: {
  vault: Vault;
  folder: string | null;
  /** Says a document is about to leave because the person took its making back. */
  expectRemoval: (slug: string) => () => void;
  /** Chooses a concept whose document Undo has just put back. */
  chooseAgain: (concept: ChosenConcept) => void;
  toast: ReturnType<typeof useToast>;
  t: Translate;
}) {
  const vaultRef = useRef(vault);
  const folderRef = useRef(folder);
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => void (onScreen.current = false);
  }, []);
  const folderWaits = useRef(new Set<() => void>());
  useEffect(() => {
    vaultRef.current = vault;
    folderRef.current = folder;
    folderWaits.current.forEach((look) => look());
  });
  /** A file just made has no handle, and one just deleted still has its own, until the folder's next render; a screen that was left renders no more. */
  const folderShows = useCallback((slug: string, there: boolean) => new Promise<void>((resolve) => {
    const waits = folderWaits.current;
    const done = () => {
      waits.delete(look);
      expired();
      resolve();
    };
    const look = () => {
      if (!onScreen.current || vaultRef.current.fileHandles.has(slug) === there) done();
    };
    const expired = deadline(done, FOLDER_SHOWS_WRITE_MS);
    waits.add(look);
    look();
  }), []);
  // Only the newest change can be undone, so only its toast may still offer Undo.
  const withdrawUndoToast = useCallback(() => {
    if (kept.undoToastId !== null) toast.dismiss(kept.undoToastId);
    kept.undoToastId = null;
  }, [toast]);

  // Undo never writes into another folder, so its offer does not follow the person there.
  useEffect(() => {
    if (folder !== null && kept.write && kept.write.folder !== folder) withdrawUndoToast();
  }, [folder, withdrawUndoToast]);

  /** The file's exact text, `null` when it is gone; one that is not UTF-8 rejects with `not-utf8`. */
  const readText = useCallback(async (slug: string): Promise<string | null> => {
    const { fileHandles, handle: folderHandle } = vaultRef.current;
    let file: File;
    try {
      // A screen left right after it made the file never listed it, so the folder itself is asked.
      const handle = fileHandles.get(slug) ?? (folderHandle && (await fileAt(folderHandle, `${slug}.md`)));
      if (!handle) return null;
      file = await handle.getFile();
    } catch {
      return null;
    }
    const seen = await versionOf(file);
    if (!("text" in seen)) throw new CodedFailure("not-utf8", `${slug}.md`);
    return seen.text;
  }, []);

  const takeBack = useCallback(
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
      const about = { offer: documentNotice(write.slug) };
      const steps: { slug: string; step: UndoStep }[] = [];
      for (const file of [...write.files].reverse()) {
        await folderShows(file.slug, file.after !== null);
        // What was written is UTF-8, so a file that no longer is has changed since.
        const step = await readText(file.slug).then((current) => planUndo(file, asEdited(current)), () => "changed" as const);
        if (step === "changed") {
          toast.show(t("manualWrite.undoChanged"), "error", undefined, about);
          return;
        }
        // Words typed since, in the documents editor or in the concept's own panel, would go with the document.
        const { handle } = vaultRef.current;
        if (step.action === "delete" && (hasUnsavedText() || (handle && editorHoldsText(folderPathOnDisk(handle), file.slug)))) {
          toast.show(t("manualWrite.undoUnsaved"), "warning", undefined, about);
          return;
        }
        steps.push({ slug: file.slug, step });
      }
      const writer = vaultRef.current;
      let gotUid = false;
      try {
        for (const { slug, step } of steps) {
          if (step.action === "delete") {
            const removalFailed = expectRemoval(slug);
            await writer.deleteDoc(slug, { expectedText: step.written }).catch((error: unknown) => {
              removalFailed();
              throw error;
            });
          } else {
            // Put back as it was, it is no edit by the person; the window tells it from one made outside.
            const put = await withinAppWriteWindow(writer.handle ? folderPathOnDisk(writer.handle) : "", () => step.action === "create"
              ? writer.createDoc(slug, step.content, { isEdit: false, isRestore: true })
              : writer.saveDoc(slug, step.content, { expectedText: step.written, isEdit: false }), slug);
            gotUid ||= put !== step.content;
          }
          write.files = write.files.filter((file) => file.slug !== slug);
        }
        kept.write = null;
        withdrawUndoToast();
        if (write.chosen !== undefined && onScreen.current) chooseAgain(write.chosen);
        const wasNew = steps.some(({ slug, step }) => slug === write.slug && step.action === "delete");
        toast.show(t(wasNew ? "manualWrite.undoneNewFile" : gotUid ? "manualWrite.undoneWithUid" : "manualWrite.undone", { name: write.name }), "info", undefined, about);
      } catch {
        // A file already put back is out of `write`, so another Undo tries only what is left.
        toast.show(t(write.files.length < steps.length ? "manualWrite.undoPartly" : "manualWrite.undoFailed"), "error", undefined, about);
      }
    },
    [chooseAgain, expectRemoval, folderShows, readText, t, toast, withdrawUndoToast],
  );
  // A second press while the first is putting the files back is the same request, not a change since.
  const undoKept = useCallback(async (id: number) => {
    if (kept.undoing === id) return;
    kept.undoing = id;
    await takeBack(id).finally(() => void (kept.undoing = null));
  }, [takeBack]);
  const undo = useCallback((id: number) => handEditsLanded().then(() => undoKept(id)), [undoKept]);

  const writeAndOfferUndo = useCallback(
    async ({ slug, name, write, message, chosen, also }: ManualWriteRequest) => {
      // A file that is not UTF-8 is refused here, before its write: Undo would put back replacement characters.
      const before = await readText(slug);
      const alsoBefore = also ? await readText(also.slug) : null;
      withdrawUndoToast();
      const files: ManualFileWrite[] = [];
      /** Whether the write changed its file. A file it took away is kept whole, for Undo to make again. */
      const wrote = async (at: string, had: string | null, run: FileWrite) => {
        const left = await run();
        if (left === false) return false;
        files.push({ slug: at, before: left === null ? had : asEdited(had), after: asEdited(left) });
        return true;
      };
      if (!(await wrote(slug, before, write))) return false;
      if (also) await wrote(also.slug, alsoBefore, also.write);
      kept.count += 1;
      const id = kept.count;
      kept.write = { id, slug, name, folder: folderRef.current, files, chosen };
      kept.undoToastId = toast.show(typeof message === "function" ? message() : message, "success", { label: t("manualWrite.undo"), onClick: () => void undo(id), undoes: true }, { offer: documentNotice(slug) });
      return true;
    },
    [readText, t, toast, undo, withdrawUndoToast],
  );

  const runManualWrite = useCallback((request: ManualWriteRequest) => trackHandEdit(writeAndOfferUndo(request)), [writeAndOfferUndo]);

  /** Takes back the newest act a notice offered to undo; a hand edit through this screen, which shows the folder now. */
  const undoLastManualWrite = useCallback(() => {
    if (handEditOnItsWay()) {
      // Pressed for the edit on its way: one that fails says so itself, and nothing older goes in its place.
      const before = kept.count;
      void handEditsLanded().then(async () => {
        if (kept.count > before && kept.write) await undoKept(kept.write.id);
      });
      return true;
    }
    if (newestUndoBox() !== kept.undoToastId && pressNewestUndo()) return true;
    if (!kept.write) {
      toast.show(t("manualWrite.undoNone"), "info");
      return false;
    }
    void undoKept(kept.write.id);
    return true;
  }, [t, toast, undoKept]);

  return { runManualWrite, undoLastManualWrite } as const;
}
