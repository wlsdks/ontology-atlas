import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";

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
        disabled={submitting || deleting || writeDisabled}
      >
        {submitting ? t("actions.saving") : t("actions.createAndContinue")}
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
  onCancel,
  onChooseBehavior,
}: {
  isDirty: boolean;
  submitting: boolean;
  deleting: boolean;
  writeDisabled: boolean;
  onCancel: () => void;
  onChooseBehavior: (behavior: SubmitBehavior) => void;
}) {
  const t = useTranslations("settings.projectForm");
  const primarySubmitLabel = submitting ? t("actions.saving") : t("actions.saveAndContinue");
  const returnSubmitLabel = t("actions.saveAndReturn");
  const dirtyStateLabel = isDirty ? t("actions.dirty") : t("actions.clean");
  return (
    /* This band floats over the scrolling form, so it takes the ladder's lowest floating shadow. */
    <div className="flex flex-col gap-2 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)] shadow-[inset_0_1px_0_var(--color-overlay-2),var(--shadow-elevation-1)] md:flex-row md:items-center md:justify-between">
      <p data-testid="project-save-state" data-dirty={isDirty} className={cn("shrink-0 text-body", isDirty ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-tertiary)]")}>
        {dirtyStateLabel}
      </p>
      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center md:justify-end">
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
        <Button
          data-testid="project-save-return-top"
          type="submit"
          data-submit-behavior="return"
          variant="outline"
          onClick={() => {
            onChooseBehavior("return");
          }}
          disabled={submitting || deleting || writeDisabled}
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
          disabled={submitting || deleting || writeDisabled}
          className="col-span-2 justify-center md:col-span-1 md:min-w-[88px]"
        >
          {primarySubmitLabel}
        </Button>
      </div>
    </div>
  );
}

export function DangerRow({
  submitting,
  deleting,
  onDelete,
}: {
  submitting: boolean;
  deleting: boolean;
  onDelete: () => void;
}) {
  const t = useTranslations("settings.projectForm");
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
        onClick={onDelete}
        disabled={deleting || submitting}
        className="ml-auto shrink-0 border-[color:var(--color-border-soft)] text-[color:var(--color-danger-text)] hover:border-[color:var(--color-danger-a50)]"
      >
        {deleting ? t("actions.deleting") : t("actions.delete")}
      </Button>
    </div>
  );
}
