import { CopyWords } from "@/shared/ui/fields/gone-file";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Button, Dialog } from "@/shared/ui";
import { useSaveOverLabel } from "@/shared/ui/fields/outside-change-choice";

type SubmitBehavior = "stay" | "return";

/** Creating has one way forward, into the new project. Editing saves from its sticky band. */
export function CreateActionRow({
  submitting,
  deleting,
  writeDisabled,
  onCancel,
  onChooseBehavior,
}: {
  submitting: boolean;
  deleting: boolean;
  writeDisabled: boolean;
  onCancel: () => void;
  onChooseBehavior: (behavior: SubmitBehavior) => void;
}) {
  const t = useTranslations("settings.projectForm");
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[color:var(--color-overlay-2)] pt-6">
      <Button
        data-testid="project-cancel"
        type="button"
        variant="ghost"
        onClick={onCancel}
        disabled={submitting || deleting}
      >
        {t("actions.cancel")}
      </Button>
      <Button
        data-testid="project-save"
        type="submit"
        data-submit-behavior="stay"
        onClick={() => {
          onChooseBehavior("stay");
        }}
        busy={submitting}
        busyLabel={t("actions.saving")}
        disabled={deleting || writeDisabled}
      >
        {t("actions.createAndContinue")}
      </Button>
    </div>
  );
}

/**
 * Keeps the band and what a save was refused for below the title bar, and tells the sections under
 * it how tall both stand so a link or a focused field stops clear of them.
 */
export function StickySaveSeat({ children }: { children: ReactNode }) {
  const seatRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const seat = seatRef.current;
    const form = seat?.parentElement;
    if (!seat || !form || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      form.style.setProperty("--project-save-seat-height", `${seat.offsetHeight}px`);
    });
    observer.observe(seat);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={seatRef} data-testid="project-save-seat" className="sticky top-[calc(var(--app-title-bar-height)+0.5rem)] z-10 flex flex-col gap-2 rounded-panel bg-[color:var(--color-panel)]">
      {children}
    </div>
  );
}

export function EditSaveBand({
  isDirty,
  submitting,
  deleting,
  writeDisabled,
  hasClash,
  isAside,
  goneWords,
  onCancel,
  onChooseBehavior,
}: {
  isDirty: boolean;
  submitting: boolean;
  deleting: boolean;
  writeDisabled: boolean;
  /** The file changed a field the person was writing in: one button saves over it, and says so. */
  hasClash: boolean;
  /** Words put aside would go with the form, so it stays. */
  isAside: boolean;
  /** What can be copied once the document is gone, where Save stood; null while it is there. */
  goneWords: string | null;
  onCancel: () => void;
  onChooseBehavior: (behavior: SubmitBehavior) => void;
}) {
  const t = useTranslations("settings.projectForm");
  const returnSubmitLabel = t("actions.saveAndReturn");
  const saveLabel = useSaveOverLabel(hasClash, t("actions.saveAndContinue"));
  const dirtyStateLabel = isDirty ? t("actions.dirty") : t("actions.clean");
  return (
    /* This band floats over the scrolling form, so it takes the ladder's lowest floating shadow. */
    <div className="flex gap-2 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)] shadow-[inset_0_1px_0_var(--color-overlay-2),var(--shadow-elevation-1)] flex-row items-center justify-between">
      <p data-testid="project-save-state" data-dirty={isDirty} className={cn("shrink-0 text-body", isDirty ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-tertiary)]")}>
        {dirtyStateLabel}
      </p>
      <div className="grid-cols-2 gap-2 flex flex-wrap items-center justify-end">
        <Button
          data-testid="project-cancel-top"
          type="button"
          variant="ghost"
          onClick={onCancel}
          disabled={submitting || deleting}
          className="justify-center"
        >
          {t("actions.cancel")}
        </Button>
        {goneWords === null ? (
        <>
        <Button
          data-testid="project-save-return-top"
          type="submit"
          data-submit-behavior="return"
          variant="outline"
          onClick={() => {
            onChooseBehavior("return");
          }}
          disabled={submitting || deleting || writeDisabled || hasClash || isAside}
          className="justify-center"
        >
          {returnSubmitLabel}
        </Button>
        <Button
          data-testid="project-save-top"
          type="submit"
          data-submit-behavior="stay"
          onClick={() => {
            onChooseBehavior("stay");
          }}
          busy={submitting}
          busyLabel={t("actions.saving")}
          disabled={deleting || writeDisabled}
          className="justify-center col-span-1 min-w-[88px]"
        >
          {saveLabel}
        </Button>
        </>
        ) : <CopyWords text={goneWords} testId="project-form-copy" />}
      </div>
    </div>
  );
}

/** Asks before deleting in the app's own dialog: the installed app's webview never shows `window.confirm`. */
export function DangerRow({
  projectName,
  submitting,
  deleting,
  onDelete,
}: {
  projectName: string;
  submitting: boolean;
  deleting: boolean;
  onDelete: () => void;
}) {
  const t = useTranslations("settings.projectForm");
  // Held from the question on: it deletes the version shown then, not one written while the question stood open.
  const [deleteAsked, setDeleteAsked] = useState<(() => void) | null>(null);
  const close = () => setDeleteAsked(null);
  return (
    <div
      data-testid="project-danger-row"
      className="mt-4 flex items-center gap-3 rounded-card border border-dashed border-[color:var(--color-border-strong)] px-4 py-3"
    >
      <div className="min-w-0">
        <p className="text-body text-[color:var(--color-text-secondary)]">
          {t("actions.deleteRowTitle")}
        </p>
        <p className="mt-0.5 text-label text-[color:var(--color-text-quaternary)]">
          {t("actions.deleteRowCaption")}
        </p>
      </div>
      <Button
        data-testid="project-delete"
        type="button"
        variant="outline"
        onClick={() => setDeleteAsked(() => onDelete)}
        disabled={deleting || submitting}
        className="ml-auto shrink-0 border-[color:var(--color-border-soft)] text-[color:var(--color-danger-text)] hover:border-[color:var(--color-danger-a50)]"
      >
        {deleting ? t("actions.deleting") : t("actions.delete")}
      </Button>
      <Dialog
        open={deleteAsked !== null}
        onClose={close}
        role="alertdialog"
        labelledBy="project-delete-title"
        testId="project-delete-dialog"
        initialFocus="container"
      >
        <h2
          id="project-delete-title"
          className="break-keep text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
        >
          {t("actions.deleteConfirm", { name: projectName })}
        </h2>
        <p className="mt-2 break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
          {t("actions.deleteConfirmBody")}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" data-testid="project-delete-cancel" onClick={close}>
            {t("actions.cancel")}
          </Button>
          <Button
            type="button"
            variant="danger"
            data-confirm-step
            data-testid="project-delete-confirm"
            onClick={() => {
              close();
              deleteAsked?.();
            }}
          >
            {t("actions.delete")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
