import type { CopyTranslate } from "../../lib/translator";
import { DocumentConfirmStep } from "../DocumentConfirmStep";

/**
 * What a document holds that no commit does. "uncounted" is a change whose lines the page was not
 * given, as when the folder's diff is past its ceiling: still a loss, and still said.
 */
export type UncommittedLines = { added: number; removed: number } | "uncounted";

/**
 * Restore: this commit's content for one document, landing as an uncommitted change. The
 * confirm says whether uncommitted lines go with it, that Discard returns to the last commit and
 * so cannot bring those back, and which documents stay.
 */
export function RestoreDock({
  t,
  path,
  when,
  pending,
  others,
  busy,
  onRestore,
}: {
  t: CopyTranslate;
  path: string;
  when: string;
  pending: UncommittedLines | null;
  others: number;
  busy: boolean;
  onRestore: (path: string, others: number) => Promise<boolean>;
}) {
  return (
    // Armed, the confirm takes the heading row's full width, under the heading it belongs to.
    <div
      className="flex min-w-0 flex-col gap-2 has-[[data-testid=atlas-git-restore-step]]:basis-full"
      data-testid="atlas-git-restore-dock"
    >
      <DocumentConfirmStep
        testIdPrefix="atlas-git-restore"
        doorLabel={t("restoreDoor")}
        doorName={t("restoreAction", { path })}
        confirmLabel={t("restoreButton")}
        busyLabel={t("restoreRunning")}
        cancelLabel={t("cancelButton")}
        tone="primary"
        busy={busy}
        onConfirm={() => onRestore(path, others)}
      >
        <p className="text-label leading-prose text-[color:var(--color-text-secondary)]">
          {t("restoreConfirmBody", { path, when })}
        </p>
        {pending ? (
          <p className="text-label leading-prose text-[color:var(--color-danger-text)]">
            {pending === "uncounted"
              ? t("restoreConfirmPendingUncounted")
              : t("restoreConfirmPending", { added: pending.added, removed: pending.removed })}
          </p>
        ) : null}
        <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">
          {t(pending ? "restoreConfirmLandsOver" : "restoreConfirmLands")}
          {others > 0 ? ` ${t("restoreConfirmOthers", { count: others })}` : ""}
        </p>
      </DocumentConfirmStep>
    </div>
  );
}
