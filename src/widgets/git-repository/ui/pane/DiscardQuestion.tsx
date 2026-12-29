import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { holdFor } from "@/shared/lib/scheduling/delays";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button } from "@/shared/ui";
import { RowDisclosure } from "@/shared/ui/controls/row-disclosure";

import { nameOf } from "../../lib/file-names";
import type { FileQuestion } from "../../model/file-acts";

/** Past the row's own opening, and short enough to leave the person's next scroll alone. */
const FOLLOWS_OPENING_MS = 400;

/** Asked under the file's own heading: what goes, where to, and whether it can come back. */
export function DiscardQuestion({ question, isActing, onDiscard, onCancel }: {
  /** `null` while nothing is asked of this file. */
  question: FileQuestion | null;
  isActing: boolean;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(question);
  if (question && question !== last) setLast(question);
  return (
    <RowDisclosure open={question !== null} id={id}>
      {last ? <Question question={last} isActing={isActing} onDiscard={onDiscard} onCancel={onCancel} /> : null}
    </RowDisclosure>
  );
}

function Question({ question, isActing, onDiscard, onCancel }: {
  question: FileQuestion;
  isActing: boolean;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const isWaiting = useDelayedVisible(isActing);
  const ref = useRef<HTMLDivElement>(null);
  // The row's height is still opening; the list follows it to where the answers stand.
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const box = element.closest(".ai-row-disclosure") ?? element;
    const observer = new ResizeObserver(() => element.scrollIntoView?.({ block: "nearest" }));
    observer.observe(box);
    const letGo = holdFor(() => observer.disconnect(), FOLLOWS_OPENING_MS);
    return () => { letGo(); observer.disconnect(); };
  }, [question]);
  const { file, change, asks } = question;
  const name = nameOf(file.path);
  const bringsBack = asks.goes === "lastCommit" && change === "deleted";
  const title = asks.goes === "trash" ? t("discard.titleNew", { name }) : bringsBack ? t("discard.titleDeleted", { name }) : t("discard.title", { name });
  const isLost = asks.goes === "lastCommit" && !bringsBack && !asks.held && asks.instead === null;
  const what = () => {
    if (asks.goes === "trash") return t("discard.bodyNew");
    if (asks.goes === "both") return t("discard.bodyRename", { name, oldName: nameOf(file.oldPath ?? "") });
    if (bringsBack) return t("discard.bodyDeleted");
    if (asks.instead === "trash") return t("discard.bodyToTrash");
    if (asks.changes === null) return t(isLost ? "discard.bodyNotHeldUncounted" : "discard.bodyUncounted");
    return t(isLost ? "discard.bodyNotHeld" : "discard.body", { count: asks.changes });
  };
  return (
    <div ref={ref} className="pt-2.5 pr-(--git-edge) pb-3 pl-(--name-edge)">
      <div
        role="group"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        data-testid="git-discard-question"
        className="max-w-(--git-measure) rounded-card bg-[color:var(--color-elevated)] px-5 py-4"
      >
        <h4 id={`${id}-title`} className="text-title font-[var(--font-weight-strong)] break-words text-[color:var(--color-text-primary)]">{title}</h4>
        <p id={`${id}-body`} className="mt-1 text-body text-[color:var(--color-text-secondary)]">
          {isLost ? <strong className="block font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text)]">{t("discard.unrecoverable")}</strong> : null}
          {what()}
        </p>
        <div className="mt-3 flex items-center gap-3.5">
          <Button variant={isLost ? "danger" : "primary"} size="sm" waiting={isWaiting} data-confirm-step data-testid="git-discard-confirm" onClick={onDiscard}>
            {asks.goes === "trash" ? t("discard.moveToTrash") : bringsBack ? t("discard.bringBack") : isLost ? t("discard.forGood") : t("discardButton")}
          </Button>
          <Button variant="outline" size="sm" data-focus="cancel" onClick={onCancel}>
            {t("cancelButton")}
          </Button>
        </div>
      </div>
    </div>
  );
}
