import { useId, useMemo, useReducer, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "use-intl";
import {
  EXIT_TRANSITION,
  MOTION,
  SHEET_RISE,
  SHEET_SETTLED,
  useExitLockout,
} from '@/shared/motion';
import { mergeRefs } from "@/shared/lib/merge-refs";
import { useBodyScrollLock } from "@/shared/lib/overlays/use-body-scroll-lock";
import { useDialogFocusTrap } from "@/shared/lib/overlays/use-dialog-focus-trap";
import { isPickerAbort } from "@/shared/lib/failures/picker-abort";
import { pickTauriVaultDirectory } from "@/shared/lib/vault-folder/native-vault/tauri-vault-location";
import { Button } from "@/shared/ui/controls/button";
import { CloseButton } from "@/shared/ui/controls/close-button";
import { SegmentedControl } from "@/shared/ui/fields/segmented-control";
import { useLocalVaultActions, useLocalVaultState } from "@/entities/vault-session";
import { parseBlockManifest, type BlockManifest } from "../model/block-manifest";
import { readNoteTexts } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";
import { editorSlug } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { readBlockDirectory, type BlockDirectoryHandleLike } from "../model/block-fsa";
import {
  planBlockImport,
  type BlockConflictResolution,
  type BlockImportFile,
} from "../model/merge-plan";
import { useImportUndo, type ImportedFile } from "../model/use-import-undo";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

interface PreviewSource {
  files: BlockImportFile[];
  blockName: string;
  blockSlug: string;
  sourceProject: string;
  manifest?: BlockManifest;
}

export interface BlockImportTrigger {
  label: string;
  caption: string;
  action: string;
  title: string;
  disabled: boolean;
  onPick: () => void;
  /** Why the last pick brought nothing in. */
  error: string | null;
  /** The import this screen made last, while it can be taken back. */
  imported: { status: string; undoLabel: string; onUndo: () => void } | null;
}

interface ImportUiState {
  preview: PreviewSource | null;
  error: string | null;
}

type ImportUiAction =
  | { type: "open-preview"; preview: PreviewSource }
  | { type: "close-preview" }
  | { type: "set-error"; error: string | null }
  | { type: "discard-invalid-preview"; preview: PreviewSource; error: string };

function importUiReducer(state: ImportUiState, action: ImportUiAction): ImportUiState {
  switch (action.type) {
    case "open-preview":
      return { preview: action.preview, error: null };
    case "close-preview":
      return { ...state, preview: null };
    case "set-error":
      return { ...state, error: action.error };
    case "discard-invalid-preview":
      // A newly selected folder may have replaced this preview while React was
      // retrying the render. Discard only the identity that failed planning.
      if (state.preview !== action.preview) return state;
      return { preview: null, error: action.error };
  }
}

/** A list's heading in the preview. */
const LIST_HEADING = "text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]";

/** Zero writes before approval; conflicts skip or take a block prefix (`merge-plan.ts`); an import can be taken back. */
export function BlockImportModule({
  renderTrigger,
}: {
  renderTrigger: (trigger: BlockImportTrigger) => ReactNode;
}) {
  const t = useTranslations("ontologyBlocks");
  const { status, manifest } = useLocalVaultState("status", "manifest");
  const { createDoc, deleteDoc } = useLocalVaultActions();
  const [{ preview, error }, dispatchImportUi] = useReducer(importUiReducer, {
    preview: null,
    error: null,
  });
  const { undoable, offer, undo } = useImportUndo();
  const titleId = useId();
  const [resolution, setResolution] = useState<BlockConflictResolution>("skip");

  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState(false);
  const { ref: blockImportScrimLockoutRef, onAnimationStart: blockImportScrimLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const { ref: blockImportDialogLockoutRef, onAnimationStart: blockImportDialogLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();

  const existingSlugs = useMemo(
    () => new Set(manifest?.docs.map((d) => d.slug) ?? []),
    [manifest],
  );

  const existingUidClaims = useMemo(() => {
    const claims = new Set<string>();
    for (const doc of manifest?.docs ?? []) {
      const uid = doc.frontmatter.uid;
      if (typeof uid === "string" && uid.trim()) claims.add(uid.trim());
      const merged = doc.frontmatter.merged_uids;
      if (Array.isArray(merged)) {
        for (const value of merged) {
          if (typeof value === "string" && value.trim()) claims.add(value.trim());
        }
      }
    }
    return claims;
  }, [manifest]);

  const { plan, planError } = useMemo(() => {
    if (!preview) return { plan: null, planError: false };
    try {
      return {
        plan: planBlockImport(preview.files, existingSlugs, {
          resolution,
          blockName: preview.blockName,
          blockSlug: preview.blockSlug,
          sourceProject: preview.sourceProject,
          manifest: preview.manifest,
          existingUidClaims,
        }),
        planError: false,
      };
    } catch {
      return { plan: null, planError: true };
    }
  }, [preview, existingSlugs, existingUidClaims, resolution]);

  if (planError && preview) {
    dispatchImportUi({ type: "discard-invalid-preview", preview, error: t("importError") });
  }

  const vaultLoaded = status === "loaded" && Boolean(manifest);
  const open = preview !== null;
  useBodyScrollLock(open);

  // Never while writes are in flight, or an import is hidden mid-write.
  const closePreview = () => {
    if (!busy) dispatchImportUi({ type: "close-preview" });
  };
  const previewRef = useDialogFocusTrap<HTMLElement>({ open, onEscape: closePreview });

  const pickBlockFolder = async () => {
    if (!vaultLoaded) return;
    dispatchImportUi({ type: "set-error", error: null });
    try {
      const directory = (await pickTauriVaultDirectory(t("importAria"))) as BlockDirectoryHandleLike | null;
      if (!directory) return;
      const { files, manifestRaw } = await readBlockDirectory(directory);
      if (files.length === 0) {
        dispatchImportUi({ type: "set-error", error: t("importEmpty") });
        return;
      }
      const blockManifest = manifestRaw ? parseBlockManifest(manifestRaw) : null;
      if (manifestRaw && !blockManifest) {
        throw new Error("Invalid ontology block manifest");
      }
      const blockName = blockManifest?.blockName?.trim() || directory.name;
      const [notes, blockSlug] = await Promise.all([readNoteTexts(files.map((file) => file.raw)), editorSlug(blockName)]);
      setResolution("skip");
      setDialogError(false);
      dispatchImportUi({
        type: "open-preview",
        preview: {
          files: files.map((file, at) => ({ ...file, frontmatter: notes[at]!.frontmatter, firstHeading: notes[at]!.firstHeading })),
          blockName,
          blockSlug,
          sourceProject: blockManifest?.sourceProject?.trim() || directory.name,
          ...(blockManifest ? { manifest: blockManifest } : {}),
        },
      });
    } catch (error) {
      if (isPickerAbort(error)) return;
      dispatchImportUi({ type: "set-error", error: t("importError") });
    }
  };

  const confirmImport = async () => {
    if (!preview || !plan || plan.writes.length === 0 || busy) return;
    setBusy(true);
    setDialogError(false);
    /* All writes land or none do: a failure deletes exactly what this loop created, so a retry applies cleanly. */
    const landed: ImportedFile[] = [];
    try {
      for (let i = 0; i < plan.writes.length; i += 1) {
        const write = plan.writes[i];
        // Reload the manifest only on the last write — the same contract as bootstrap's run of creates.
        const content = await createDoc(write.slug, write.content, {
          skipRefresh: i < plan.writes.length - 1,
        });
        landed.push({ slug: write.slug, content });
      }
      dispatchImportUi({ type: "close-preview" });
      offer(landed);
    } catch {
      for (const { slug, content } of landed.reverse()) {
        try {
          await deleteDoc(slug, { expectedText: content });
        } catch (error) {
          // The error row below tells the person to check; the log names the page left behind.
          reportWebviewError("unhandledrejection", error);
        }
      }
      setDialogError(true);
    } finally {
      setBusy(false);
    }
  };

  const triggerTitle = !vaultLoaded
    ? t("vaultRequiredHint")
    : t("importAria");

  const newEntries = plan?.entries.filter((e) => e.status === "new") ?? [];
  const conflictEntries =
    plan?.entries.filter(
      (e) => e.status === "conflict-skipped" || e.status === "conflict-renamed",
    ) ?? [];

  return (
    <>
      {renderTrigger({
        label: t("importAction"),
        caption: t("importCaption"),
        action: t("importPick"),
        title: triggerTitle,
        disabled: !vaultLoaded,
        onPick: () => void pickBlockFolder(),
        error,
        imported: undoable && {
          status: t("importDone", { count: undoable.length }),
          undoLabel: t("undo"),
          onUndo: () => void undo(undoable),
        },
      })}

      <AnimatePresence>
        {open && plan && preview ? (
          <motion.div
            ref={blockImportScrimLockoutRef}
            data-interactive-overlay="true"
            onAnimationStart={blockImportScrimLockoutOnAnimationStart}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: EXIT_TRANSITION }}
            transition={MOTION.base}
            className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[color:var(--color-backdrop-medium)] p-6"
            onClick={closePreview}
          >
            <motion.section
              ref={mergeRefs(previewRef, blockImportDialogLockoutRef)}
              tabIndex={-1}
              onAnimationStart={blockImportDialogLockoutOnAnimationStart}
              initial={SHEET_RISE}
              animate={SHEET_SETTLED}
              exit={{ ...SHEET_RISE, transition: EXIT_TRANSITION }}
              transition={MOTION.base}
              onClick={(event) => event.stopPropagation()}
              // eslint-disable-next-line no-restricted-syntax -- a rising sheet; Dialog has no sheet variant yet
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              data-testid="block-import-dialog"
              className="flex max-h-[calc(100vh-3rem)] w-full max-w-[var(--dialog-w-sm)] flex-col overflow-hidden rounded-panel focus:outline-none border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-3)]"
            >
              <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[color:var(--color-border-soft)] px-5 py-4">
                <div className="min-w-0">
                  <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                    {t("dialogTitle")}
                  </h2>
                  <p className="mt-1 truncate text-body text-[color:var(--color-text-secondary)]">
                    {t("blockLine", { blockName: preview.blockName, count: preview.files.length })}
                  </p>
                  <p className="mt-0.5 text-label text-[color:var(--color-text-tertiary)]">{t("dialogSubtitle")}</p>
                </div>
                <CloseButton
                  label={t("closeAria")}
                  disabled={busy}
                  onClick={closePreview}
                  data-testid="block-import-close"
                />
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                {newEntries.length > 0 ? (
                  <section data-testid="block-import-new">
                    <h3 className={LIST_HEADING}>{t("newHeading", { count: newEntries.length })}</h3>
                    <ul className="mt-1.5 space-y-1">
                      {newEntries.map((entry) => (
                        <li key={entry.originalSlug} className="flex items-baseline justify-between gap-3 text-body">
                          <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{entry.title}</span>
                          <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-quaternary)]">{entry.finalSlug}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {conflictEntries.length > 0 ? (
                  <section data-testid="block-import-conflicts" className={newEntries.length > 0 ? "mt-4" : undefined}>
                    <h3 className={LIST_HEADING}>{t("conflictHeading", { count: conflictEntries.length })}</h3>
                    <ul className="mt-1.5 space-y-1">
                      {conflictEntries.map((entry) => (
                        <li key={entry.originalSlug} className="flex min-w-0 items-baseline gap-2 text-body">
                          <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-secondary)]">
                            {entry.originalSlug}
                          </span>
                          {entry.status === "conflict-renamed" ? (
                            <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-indigo-accent)]">
                              → {entry.finalSlug}
                            </span>
                          ) : (
                            <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{t("skippedTag")}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    <SegmentedControl<BlockConflictResolution>
                      ariaLabel={t("resolutionLabel")}
                      value={resolution}
                      onChange={setResolution}
                      fill
                      className="mt-2.5"
                      options={[
                        { value: "skip", label: t("resolutionSkip"), testId: "block-import-resolution-skip" },
                        { value: "prefix", label: t("resolutionPrefix"), testId: "block-import-resolution-prefix" },
                      ]}
                    />
                  </section>
                ) : null}

                {plan.kindlessCount > 0 ? (
                  <p className="mt-3 text-label text-[color:var(--color-text-quaternary)]">
                    {t("kindlessNote", { count: plan.kindlessCount })}
                  </p>
                ) : null}

                {dialogError ? (
                  <p role="alert" className="mt-3 text-label text-[color:var(--color-status-danger)]">
                    {t("importWriteError")}
                  </p>
                ) : null}
              </div>

              <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-5 py-3">
                <Button size="sm" variant="ghost" disabled={busy} onClick={closePreview} data-testid="block-import-cancel">
                  {t("cancel")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => void confirmImport()}
                  busy={busy}
                  busyLabel={t("confirmBusy")}
                  disabled={plan.writes.length === 0}
                  data-testid="block-import-confirm"
                >
                  {t("confirm", { count: plan.writes.length })}
                </Button>
              </footer>
            </motion.section>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
