import { useId, useState } from "react";
import { useTranslations } from "use-intl";

import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button } from "@/shared/ui";
import { RowDisclosure } from "@/shared/ui/controls/row-disclosure";

import type { SettleQuestion } from "../../model/file-acts";

/** Asked under a file's heading when the choice takes an edit that nothing can hold. */
export function SettleAsks({ question, label, isActing, onSettle, onCancel }: {
  question: SettleQuestion | null;
  /** The press as the person knows it. */
  label: string;
  isActing: boolean;
  onSettle: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const isWaiting = useDelayedVisible(isActing);
  /** Its words stay while it closes. */
  const [last, setLast] = useState(label);
  if (question && label !== last) setLast(label);
  return (
    <RowDisclosure open={question !== null} id={id}>
      <div className="pr-(--git-edge) pb-4 pl-(--name-edge)">
        <div role="group" aria-labelledby={`${id}-body`} data-testid="git-settle-asks" className="max-w-(--git-measure) rounded-card bg-[color:var(--color-elevated)] px-5 py-4">
          <p id={`${id}-body`} className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text)]">{t("merge.sideNotHeld")}</p>
          <div className="mt-3 flex items-center gap-3.5">
            <Button variant="danger" size="sm" waiting={isWaiting} data-confirm-step data-testid="git-settle-confirm" onClick={onSettle}>{last}</Button>
            <Button variant="outline" size="sm" data-focus="settle-cancel" onClick={onCancel}>{t("cancelButton")}</Button>
          </div>
        </div>
      </div>
    </RowDisclosure>
  );
}
