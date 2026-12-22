import type { Translator } from "../lib/translator";
import { DocumentConfirmStep } from "./DocumentConfirmStep";

/**
 * Discard one document's uncommitted changes. Worded apart from restore: git holds no copy, so
 * nothing brings them back. The count comes from the parsed diff on screen; without one the
 * confirm gives no number.
 */
export function DiscardDock({
  t,
  path,
  status,
  delta,
  others,
  busy,
  onDiscard,
}: {
  t: Translator;
  path: string;
  status: string;
  delta: { added: number; removed: number } | null;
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
          {status === "deleted"
            ? t("discardConfirmDeleted")
            : delta && delta.added + delta.removed > 0
              ? t("discardConfirmBody", { added: delta.added, removed: delta.removed })
              : t("discardConfirmUncounted")}
        </p>
        <p className="text-caption leading-label text-[color:var(--color-text-quaternary)]">
          {t("discardConfirmOthers", { count: others })}
        </p>
      </DocumentConfirmStep>
    </div>
  );
}
