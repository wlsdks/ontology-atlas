import { useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { BranchTip } from "@/shared/lib/git/repository/branch-acts";
import { Button } from "@/shared/ui";
import { Checkbox } from "@/shared/ui/fields/checkbox";

import type { DeleteAsked } from "../../model/branch-acts";
import { useCommitAge } from "../../model/use-commit-age";
import { CutName } from "../CutName";
import { KEPT_BRANCH_END, QUESTION } from "./question-look";
import { QuestionWindow } from "./QuestionWindow";
import { QUESTION_ACTS, useFirstPress } from "./use-first-press";

interface Answers {
  onDelete: (branches: readonly BranchTip[]) => void;
  onCancel: () => void;
}

/** Asked once before merged branches are deleted: which ones, all at first but those a person most likely keeps. `isBusy` while another act runs, which this one waits for. */
export function DeleteBranchesQuestion({ asked, isBusy, ...answers }: { asked: DeleteAsked | null; isBusy: boolean } & Answers) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  /** Each question begins with its own ticks. */
  const [turn, setTurn] = useState(0);
  if (asked !== null && asked !== last) {
    setLast(asked);
    setTurn(turn + 1);
  }
  return (
    <QuestionWindow size="narrow" open={asked !== null} onClose={answers.onCancel} titleId={id} testId="git-delete-branches">
      {last ? <Asked key={turn} titleId={id} asked={last} isBusy={isBusy && asked !== null} {...answers} /> : null}
    </QuestionWindow>
  );
}

function Asked({ titleId, asked, isBusy, onDelete, onCancel }: { titleId: string; asked: DeleteAsked; isBusy: boolean } & Answers) {
  const t = useTranslations("atlasGit.deleteBranches");
  const tAct = useTranslations("atlasGit.act");
  const ageOf = useCommitAge();
  const { branches, unticked, against, remote } = asked;
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set(unticked));
  const box = useRef<HTMLDivElement>(null);
  useFirstPress(box, asked);
  const goes = branches.filter(({ name }) => !kept.has(name));
  const tick = (name: string, isTicked: boolean) => {
    const next = new Set(kept);
    if (isTicked) next.delete(name);
    else next.add(name);
    setKept(next);
  };
  return (
    <div ref={box}>
      <h2 id={titleId} className={QUESTION.title}>{goes.length === 0 ? t("none") : t("title", { count: goes.length })}</h2>
      <p className={QUESTION.sentence}>{t("held", { branch: against })} {remote === null ? t("names") : t("namesAndRemote", { remote })}</p>
      <ul aria-label={t("list")} className="mt-3.5 max-h-[min(20.75rem,45dvh)] overflow-y-auto overscroll-contain rounded-card bg-[color:var(--color-canvas)] py-1.5">
        {branches.map(({ name, committedAt }) => (
          <li key={name}>
            <Checkbox
              tone="quiet"
              checked={!kept.has(name)}
              onChange={(event) => tick(name, event.target.checked)}
              className="h-8 w-full gap-2.5 px-3.5 text-body text-[color:var(--color-text-primary)]"
              label={
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <CutName name={name} keepEnd={KEPT_BRANCH_END} className="flex-1" />
                  {committedAt === null ? null : <span className="shrink-0 tabular-nums text-[color:var(--color-text-secondary)]">{ageOf(committedAt)}</span>}
                </span>
              }
            />
          </li>
        ))}
      </ul>
      <p role="status" className={isBusy ? `mt-3 ${QUESTION.sentence}` : "sr-only"}>{isBusy ? tAct("waits.busy") : null}</p>
      <div {...QUESTION_ACTS} className="mt-4.5 flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onCancel}>{tAct("cancel")}</Button>
        <Button size="sm" variant="danger" data-confirm-step waiting={isBusy} disabled={goes.length === 0} data-testid="git-delete-branches-go" onClick={() => onDelete(goes)}>{t("go", { count: goes.length })}</Button>
      </div>
    </div>
  );
}
