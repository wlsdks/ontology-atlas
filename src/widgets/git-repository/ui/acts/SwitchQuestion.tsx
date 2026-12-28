import { useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { ChangesGo } from "@/shared/lib/git/repository/branch-acts";
import { Button } from "@/shared/ui";
import { useRovingRadioGroup } from "@/shared/lib/keyboard/use-roving-radio-group";
import { RadioDot, radioRowClass } from "@/shared/ui/fields/radio-row";

import { branchOf, WAYS, type SwitchGoal, type SwitchQuestion as Question } from "../../model/branch-acts";
import { CutName } from "../CutName";
import { KEPT_BRANCH_END, QUESTION } from "./question-look";
import { QuestionFiles } from "./QuestionFiles";
import { QuestionWindow } from "./QuestionWindow";
import { QUESTION_ACTS, useFirstPress } from "./use-first-press";

const BLOCKED = { ignored: "blockedBody", "not-kept": "blockedNotKeptBody", uncommitted: "blockedCommitBody" } as const;

interface Answers {
  onGo: (way: ChangesGo) => void;
  onCancel: () => void;
  /** Asks anew, with the files as they are by then. */
  onAgain: (goal: SwitchGoal) => void;
  /** Opens a changed file. */
  onSee: (path: string) => void;
}

/** Asked once before a switch that touches uncommitted files, or that goes while an agent is open in this folder. */
export function SwitchQuestion({ asked, ...answers }: { asked: Question | null } & Answers) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  if (asked !== null && asked !== last) setLast(asked);
  return (
    <QuestionWindow open={asked !== null} onClose={answers.onCancel} titleId={id} testId="git-switch-question">
      {last ? <Asked key={branchOf(last.goal) + last.offers.kind} titleId={id} asked={last} {...answers} /> : null}
    </QuestionWindow>
  );
}

function Asked({ titleId, asked, onGo, onCancel, onAgain, onSee }: { titleId: string; asked: Question } & Answers) {
  const t = useTranslations("atlasGit.act");
  const { goal, files, total, hasOpenAgent, offers, seen } = asked;
  const branch = branchOf(goal);
  const [way, setWay] = useState<ChangesGo>("bring");
  const { groupProps, itemProps } = useRovingRadioGroup({ value: way, values: WAYS, onChange: setWay });
  const box = useRef<HTMLDivElement>(null);
  useFirstPress(box, asked);
  const about = offers.kind === "both" ? null : offers.files;
  const hasFiles = about === null && total > 0;
  const asksWay = hasFiles && WAYS.length > 1;
  const goes: ChangesGo = offers.kind === "only-stash" ? "stash" : asksWay ? way : "bring";
  const count = about?.length ?? total;

  const wordsOf = (): { title: string; body: string | null } => {
    switch (offers.kind) {
      case "both":
        return hasFiles
          ? { title: t(asksWay ? "askTitle" : "askBringTitle", { count: total }), body: asksWay ? null : t("bring.note") }
          : { title: t("askOpenTitle", { branch }), body: null };
      case "only-stash":
        return { title: t("inWayTitle", { count }), body: t("inWayBody", { count }) };
      case "only-bring":
        return { title: t("notKeptTitle"), body: t("notKeptBody", { count, total }) };
      case "nothing":
        return { title: t("blockedTitle"), body: t(BLOCKED[offers.because], { count }) };
      case "saved-meanwhile":
        return { title: t("savedTitle"), body: t("savedBody") };
    }
  };
  const { title, body } = wordsOf();
  const wasSaved = offers.kind === "saved-meanwhile";
  const named = about?.map((path) => ({ path })) ?? files;
  const see = () => (named[0] === undefined ? onCancel() : onSee(named[0].path));
  /** Changes shows no file that Git ignores. */
  const canOpen = offers.kind === "nothing" && offers.because !== "ignored";
  const from = seen.branch ?? seen.head?.slice(0, 7);
  return (
    <div ref={box}>
      <h2 id={titleId} className={QUESTION.title}>{title}</h2>
      {wasSaved ? <p className={QUESTION.sentence}>{t("savedKept", { count: total })}</p> : null}
      {body !== null ? <p className={QUESTION.sentence}>{body}</p> : null}
      {hasOpenAgent ? <p data-testid="git-switch-agent" className={QUESTION.sentence}>{t("askOpenAgent", { branch })}</p> : null}
      {wasSaved && named.length > 0 ? <p className="mt-3 text-body text-[color:var(--color-text-tertiary)]">{t("savedList")}</p> : null}
      {named.length > 0 ? <QuestionFiles labelledBy={titleId} files={named} unlisted={count - named.length} onSee={canOpen ? onSee : undefined} /> : null}
      {asksWay ? (
        <div {...groupProps} aria-labelledby={titleId} className="mt-3 flex flex-col gap-1">
          {WAYS.map((each, at) => (
            <button key={each} type="button" data-way={each} {...itemProps(at)} className={radioRowClass(way === each, "items-start px-3.5 py-3")}>
              <RadioDot checked={way === each} />
              <span>
                <span className="block text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(each === "bring" ? "bring.title" : "stashWay.title")}</span>
                {/* From no branch there is no way back that takes them out. */}
                <span className="mt-0.5 block text-body font-normal text-[color:var(--color-text-tertiary)]">{t(each === "bring" ? "bring.note" : seen.branch === null ? "stashWay.note" : "stashWay.noteBack")}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <p data-testid="git-switch-way" className={`${QUESTION.branch} mt-5 flex min-w-0 gap-2`}>
        {from ? (
          <>
            <CutName name={from} keepEnd={KEPT_BRANCH_END} />
            <span className="font-normal text-[color:var(--color-text-tertiary)]">→</span>
          </>
        ) : null}
        <CutName name={branch} keepEnd={KEPT_BRANCH_END} />
      </p>
      <div {...QUESTION_ACTS} className={QUESTION.acts}>
        {wasSaved ? (
          <>
            <Button size="sm" variant="outline" data-testid="git-switch-again" onClick={() => onAgain(goal)}>{t("switchAgain")}</Button>
            <Button size="sm" data-testid="git-see-files" onClick={see}>{t("seeFiles")}</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant={offers.kind === "nothing" ? "outline" : "ghost"} onClick={onCancel}>{t(offers.kind === "nothing" ? "close" : "cancel")}</Button>
            {offers.kind === "nothing" ? null : (
              <Button size="sm" data-testid="git-switch-go" onClick={() => onGo(goes)}>{t(goes === "stash" ? "stashAndSwitch" : total > 0 ? "bringAndSwitch" : "switch")}</Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
