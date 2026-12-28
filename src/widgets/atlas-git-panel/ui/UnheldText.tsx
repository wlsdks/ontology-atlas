import type { CopyTranslate } from "../lib/translator";
import type { Unheld } from "../model/restore-said";

/** Said in the open step in place of the promise to put back: Atlas has no room to keep the text. */
export function UnheldText({ t, goes }: { t: CopyTranslate; goes: Unheld }) {
  return (
    <p role="alert" data-testid="atlas-git-unheld" className="text-label leading-prose text-[color:var(--color-text-secondary)]">
      {goes === "lost" ? (
        <>
          <strong className="block font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text-strong)]">{t("discard.unrecoverable")}</strong>
          {t("discard.bodyNotHeldUncounted")}
        </>
      ) : (
        t("unheldToTrash")
      )}
    </p>
  );
}
