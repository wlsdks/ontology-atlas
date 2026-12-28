import { useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button } from "@/shared/ui";

import { CutName } from "../../CutName";
import { KEPT_BRANCH_END, QUESTION } from "../question-look";
import { QuestionFiles } from "../QuestionFiles";
import { QuestionWindow } from "../QuestionWindow";
import { QUESTION_ACTS, useFirstPress } from "../use-first-press";
import { MergeDrawing } from "./MergeDrawing";
import type { MergeAsked } from "./merge-asked";
import { useGrowingAnswer } from "./use-growing-answer";

/** An answer this quick is shown at once, without the look before it. */
const QUICK_ANSWER_MS = 200;

interface Answers {
  onMerge: () => void;
  onCancel: () => void;
  /** Opens an uncommitted file in Changes. */
  onSee: (path: string) => void;
}

/** Asked before a branch is merged into the checked-out one: what comes in, and whether anything conflicts. */
export function MergeQuestion({ asked, ...answers }: { asked: MergeAsked | null } & Answers) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  if (asked !== null && asked !== last) setLast(asked);
  const isLooking = asked?.answer.kind === "looking";
  const isLongLook = useDelayedVisible(isLooking, QUICK_ANSWER_MS);
  return (
    <QuestionWindow open={asked !== null && (!isLooking || isLongLook)} onClose={answers.onCancel} titleId={id} testId="git-merge-question">
      {last ? <Asked key={last.theirs} titleId={id} asked={last} {...answers} /> : null}
    </QuestionWindow>
  );
}

function Asked({ titleId, asked, onMerge, onCancel, onSee }: { titleId: string; asked: MergeAsked } & Answers) {
  const t = useTranslations("atlasGit.act");
  const { theirs, mine, isTheirsFromMine, brings, uncommitted, answer } = asked;
  const { kind } = answer;
  const root = useRef<HTMLDivElement>(null);
  useFirstPress(root, theirs);
  const { box, words, isStill } = useGrowingAnswer(kind);
  const files = kind === "clash" || kind === "blocked" ? answer.files : [];
  const count = files.length;
  const sentence = kind === "clash" ? t("mergeAsk.clashBody", { count }) : kind === "blocked" ? t("blockedCommitBody", { count }) : kind === "unknown" ? t("mergeAsk.unknownBody") : null;
  const bringsWords = brings ? t(kind === "blocked" ? "mergeAsk.holds" : "mergeAsk.brings", brings) : kind === "looking" ? t("mergeAsk.counting") : null;
  return (
    <div ref={root}>
      {/* Without a line under their name the two names stand closer. */}
      <div className={cn("merge-lanes relative pl-16", bringsWords === null && "[--merge-lanes-apart:48px]")}>
        <MergeDrawing kind={kind} isTheirsFromMine={isTheirsFromMine} />
        <div ref={box} className={count > 0 ? "pb-9" : "pb-7"}>
          <div ref={words}>
            <div aria-live="polite">
              <h2 id={titleId} className={QUESTION.title}>{t(`mergeAsk.${kind}`, { count })}</h2>
              {sentence ? <p className={QUESTION.sentence}>{sentence}</p> : null}
            </div>
            {count > 0 ? <QuestionFiles labelledBy={titleId} files={files.map((path) => ({ path }))} unlisted={0} onSee={kind === "blocked" ? onSee : undefined} /> : null}
          </div>
        </div>
        <div className="h-(--merge-lanes-apart)">
          <CutName name={theirs} keepEnd={KEPT_BRANCH_END} className={QUESTION.branch} />
          {bringsWords === null ? null : <p className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{bringsWords}</p>}
        </div>
        <div className="h-10">
          <div className="flex min-w-0 gap-2">
            <CutName name={mine} keepEnd={KEPT_BRANCH_END} className={QUESTION.branch} />
            <span className="shrink-0 text-body leading-body text-[color:var(--color-text-tertiary)]">{t("mergeAsk.here")}</span>
          </div>
          <p className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{uncommitted > 0 ? t("mergeAsk.kept", { count: uncommitted }) : null}</p>
        </div>
      </div>
      <div {...QUESTION_ACTS} className={QUESTION.acts}>
        <Button size="sm" variant={kind === "blocked" ? "outline" : "ghost"} onClick={onCancel}>{t(kind === "blocked" ? "close" : "cancel")}</Button>
        {kind === "blocked" ? null : (
          <Button size="sm" data-testid="git-merge-go" disabled={kind === "looking" || !isStill} onClick={onMerge}>{t(kind === "clash" ? "mergeAsk.goAndFix" : "mergeAsk.go")}</Button>
        )}
      </div>
    </div>
  );
}
