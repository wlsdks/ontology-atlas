import type { Translator } from "../lib/translator";
import type { UncommittedLines } from "./commit-detail/RestoreDock";
import { DocumentConfirmStep } from "./DocumentConfirmStep";

/**
 * Discard one document's uncommitted changes. Worded apart from restore: git holds no copy, so
 * nothing brings them back. The count comes from the parsed diff on screen; without one the
 * confirm gives no number.
 */
export function DiscardDock({
  t,
  path,
  onDisk,
  lines,
  others,
  busy,
  onDiscard,
}: {
  t: Translator;
  path: string;
  /** False only for a document that is gone from the disk; an untracked one can still hold edits. */
  onDisk: boolean;
  lines: UncommittedLines;
  others: number;
  busy: boolean;
  onDiscard: (path: string, others: number) => Promise<boolean>;
}) {
  return (
    <div className="flex shrink-0 flex-col gap-2" data-testid="atlas-git-discard-dock">
      <DocumentConfirmStep
        testIdPrefix="atlas-git-discard"
        doorLabel={t("discardAction")}
        confirmLabel={t("discardButton")}
        busyLabel={t("discardRunning")}
        cancelLabel={t("cancelButton")}
        tone="danger"
        busy={busy}
        onConfirm={() => onDiscard(path, others)}
      >
        <p className="text-label leading-prose text-[color:var(--color-text-secondary)]">
          {!onDisk
            ? t("discardConfirmDeleted")
            : lines === "uncounted"
              ? t("discardConfirmUncounted")
              : t("discardConfirmBody", { added: lines.added, removed: lines.removed })}
        </p>
        <p className="text-caption leading-label text-[color:var(--color-text-quaternary)]">
          {t("discardConfirmOthers", { count: others })}
        </p>
      </DocumentConfirmStep>
    </div>
  );
}
