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
import { branchTrees } from "../../../model/tree/branch-tree";
import { BRANCH_INK } from "../../branch-ink";
import { MergeDrawing } from "./MergeDrawing";
import type { MergeAsked } from "./merge-asked";
import { MergeName } from "./MergeName";
import { useGrowingBox } from "@/shared/lib/render-timing/use-growing-box";

/** An answer this quick is shown at once, without the look before it. */
const QUICK_ANSWER_MS = 200;

interface Answers {
  onMerge: () => void;
  onCancel: () => void;
  /** Looks once more, in the same window. */
  onAgain: () => void;
  /** Ends the merge under way. */
  onStop: () => void;
  /** Opens an uncommitted file in Changes. */
  onSee: (path: string) => void;
}

/** Asked before a branch is merged into the checked-out one: what comes in, and whether anything conflicts. */
export function MergeQuestion({ vaultPath, asked, ...answers }: { vaultPath: string; asked: MergeAsked | null } & Answers) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  if (asked !== null && asked !== last) setLast(asked);
  const isLooking = asked?.answer.kind === "looking";
  const isLongLook = useDelayedVisible(isLooking, QUICK_ANSWER_MS);
  return (
    <QuestionWindow open={asked !== null && (!isLooking || isLongLook)} onClose={answers.onCancel} titleId={id} testId="git-merge-question">
      {last ? <Asked key={last.theirs} vaultPath={vaultPath} titleId={id} asked={last} {...answers} /> : null}
    </QuestionWindow>
  );
}

function Asked({ vaultPath, titleId, asked, onMerge, onCancel, onAgain, onStop, onSee }: { vaultPath: string; titleId: string; asked: MergeAsked } & Answers) {
  const t = useTranslations("atlasGit.act");
  const stops = useTranslations("atlasGit.commit");
  const { theirs, mine, isTheirsFromMine, brings, uncommitted, answer, isMerging = false } = asked;
  const { kind } = answer;
  const [{ hues }] = branchTrees.use(vaultPath);
  const root = useRef<HTMLDivElement>(null);
  useFirstPress(root, theirs);
  const needsName = kind === "blocked" && answer.needsName === true;
  const [isNaming, setNaming] = useState(false);
  const { box, words, isStill } = useGrowingBox(needsName && isNaming ? "naming" : kind);
  const files = "files" in answer ? answer.files : [];
  const unlisted = "unlisted" in answer ? answer.unlisted : 0;
  const count = files.length + unlisted;
  /** Nothing can be started from here. */
  const isShut = kind === "blocked" || kind === "unknown";
  const sentence = kind === "clash" ? t("mergeAsk.clashBody", { count }) : kind === "undecided" ? t("mergeAsk.maybeBody", { count }) : isShut ? answer.says : null;
  const { commits, files: filesIn } = brings ?? { commits: null, files: null };
  const bringsWords =
    commits === null ? (kind === "looking" ? t("mergeAsk.counting") : null)
    : filesIn === null ? t("mergeAsk.commits", { count: commits })
    : t(isShut ? "mergeAsk.holds" : "mergeAsk.brings", { commits, files: filesIn });
  return (
    <div ref={root}>
      {/* Without a line under their name the two names stand closer. */}
      <div className={cn("merge-lanes relative pl-16", bringsWords === null && "[--merge-lanes-apart:48px]")}>
        <MergeDrawing kind={kind} isTheirsFromMine={isTheirsFromMine} theirs={BRANCH_INK[hues.get(theirs) ?? "trunk"]} />
        <div ref={box} className={count > 0 ? "pb-9" : "pb-7"}>
          <div ref={words}>
            <div aria-live="polite">
              <h2 id={titleId} className={QUESTION.title}>{t(`mergeAsk.${kind === "undecided" ? "maybe" : kind}`, { count })}</h2>
              {sentence ? <p className={QUESTION.sentence}>{sentence}</p> : null}
              {kind === "clash" && answer.undecided > 0 ? <p className={QUESTION.sentence}>{t("mergeAsk.maybeToo", { count: answer.undecided })}</p> : null}
            </div>
            {count > 0 ? <QuestionFiles labelledBy={titleId} files={files.map((path) => ({ path }))} unlisted={unlisted} onSee={kind === "blocked" ? onSee : undefined} /> : null}
            {needsName && isNaming ? <MergeName vaultPath={vaultPath} onSet={onAgain} onCancel={() => setNaming(false)} /> : null}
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
          <p className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{uncommitted > 0 ? t(isShut ? "mergeAsk.uncommitted" : "mergeAsk.kept", { count: uncommitted }) : null}</p>
        </div>
      </div>
      <div {...QUESTION_ACTS} className={QUESTION.acts}>
        {isMerging ? <Button size="sm" variant="ghost" data-testid="git-merge-stop" onClick={onStop}>{stops("stop")}</Button> : <Button size="sm" variant={isShut ? "outline" : "ghost"} onClick={onCancel}>{t(isShut ? "close" : "cancel")}</Button>}
        {isShut && answer.canLookAgain ? <Button size="sm" onClick={onAgain}>{t("mergeAsk.again")}</Button> : null}
        {needsName && !isNaming ? <Button size="sm" data-testid="git-merge-name" onClick={() => setNaming(true)}>{t("mergeAsk.fillName")}</Button> : null}
        {kind === "blocked" && answer.putsAside ? <Button size="sm" data-testid="git-merge-put-aside" busy={isMerging} onClick={onMerge}>{t("mergeAsk.putAside")}</Button> : null}
        {isShut ? null : (
          <Button size="sm" data-testid="git-merge-go" disabled={kind === "looking" || !isStill} busy={isMerging} onClick={onMerge}>{t(kind === "clash" ? "mergeAsk.goAndFix" : "mergeAsk.go")}</Button>
        )}
      </div>
    </div>
  );
}
