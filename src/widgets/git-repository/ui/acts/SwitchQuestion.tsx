import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { ChangesGo } from "@/shared/lib/git/repository/branch-acts";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { useRovingRadioGroup } from "@/shared/lib/keyboard/use-roving-radio-group";
import { RadioDot, radioRowClass } from "@/shared/ui/fields/radio-row";
import { Dialog } from "@/shared/ui/surfaces/dialog";

import { nameOf } from "../../lib/file-names";
import { branchOf, WAYS, type SwitchGoal, type SwitchQuestion as Question } from "../../model/branch-acts";
import { LineCounts } from "../files/LineCounts";

/** Every ground, ink and measure of the question, in this one place. */
const LOOK = {
  box: "w-[min(480px,calc(100vw-2rem))] border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-5",
  title: "text-title leading-title font-[var(--font-weight-strong)] text-pretty text-[color:var(--color-text-primary)]",
  body: "mt-1.5 text-body text-pretty text-[color:var(--color-text-secondary)]",
  safe: "mt-1.5 text-body text-pretty text-[color:var(--color-text-primary)]",
  over: "mt-3 -mb-2 text-body text-[color:var(--color-text-tertiary)]",
  /** Eight names, then they scroll. */
  files: "mt-3 max-h-44 overflow-y-auto overscroll-contain",
  file: "flex min-h-5.5 items-center gap-4 font-mono text-label text-[color:var(--color-text-secondary)]",
  more: "flex min-h-5.5 items-center text-label text-[color:var(--color-text-tertiary)]",
  wayNote: "mt-0.5 block text-body font-normal text-[color:var(--color-text-tertiary)]",
} as const;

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
    <Dialog open={asked !== null} onClose={answers.onCancel} labelledBy={id} testId="git-switch-question" className={LOOK.box}>
      {last ? <Asked key={branchOf(last.goal) + last.offers.kind} titleId={id} asked={last} {...answers} /> : null}
    </Dialog>
  );
}

function Asked({ titleId, asked, onGo, onCancel, onAgain, onSee }: { titleId: string; asked: Question } & Answers) {
  const t = useTranslations("atlasGit.act");
  const { goal, files, total, hasOpenAgent, offers, seen } = asked;
  const branch = branchOf(goal);
  const [way, setWay] = useState<ChangesGo>("bring");
  const { groupProps, itemProps } = useRovingRadioGroup({ value: way, values: WAYS, onChange: setWay });
  const box = useRef<HTMLDivElement>(null);
  // A question that takes the place of another takes the keyboard that the other's press leaves behind.
  useEffect(() => {
    if (document.activeElement !== document.body && document.activeElement !== null) return;
    box.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], button')?.focus({ preventScroll: true });
  }, []);
  const about = offers.kind === "both" ? null : offers.files;
  const hasFiles = about === null && total > 0;
  const asksWay = hasFiles && WAYS.length > 1;
  const goes: ChangesGo = offers.kind === "only-stash" ? "stash" : asksWay ? way : "bring";
  const count = about?.length ?? total;

  const wordsOf = (): { title: string; body: ReactNode } => {
    switch (offers.kind) {
      case "both":
        return hasFiles
          ? { title: t(asksWay ? "askTitle" : "askBringTitle", { count: total }), body: t.rich("askBody", { branch, b: (words) => <span className="font-mono">{words}</span> }) }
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
  const named = about ?? files.map(({ path }) => path);
  const left = count - named.length;
  const see = () => (named[0] === undefined ? onCancel() : onSee(named[0]));
  return (
    <div ref={box}>
      <h2 id={titleId} className={LOOK.title}>{title}</h2>
      {wasSaved ? <p className={LOOK.safe}>{t("savedKept", { count: total })}</p> : null}
      {body !== null ? <p className={LOOK.body}>{body}</p> : null}
      {hasFiles && !asksWay ? <p className={LOOK.body}>{t("bring.note")}</p> : null}
      {hasOpenAgent ? <p data-testid="git-switch-agent" className={LOOK.body}>{t("askOpenAgent", { branch })}</p> : null}
      {wasSaved && named.length > 0 ? <p className={LOOK.over}>{t("savedList")}</p> : null}
      {named.length > 0 ? (
        <ul className={LOOK.files}>
          {named.map((path) => {
            const file = about ? null : files.find((each) => each.path === path);
            return (
              <li key={path} title={path} className={LOOK.file}>
                <span className={cn("min-w-0 flex-1", about ? "break-all" : "truncate")}>{about ? path : nameOf(path)}</span>
                {file ? <LineCounts added={file.added} removed={file.removed} className="text-label" /> : null}
              </li>
            );
          })}
          {left > 0 ? <li className={LOOK.more}>{t("moreFiles", { count: left })}</li> : null}
        </ul>
      ) : null}
      {asksWay ? (
        <div {...groupProps} aria-labelledby={titleId} className="mt-3 flex flex-col gap-1">
          {WAYS.map((each, at) => (
            <button key={each} type="button" data-way={each} {...itemProps(at)} className={radioRowClass(way === each, "items-start px-3.5 py-3")}>
              <RadioDot checked={way === each} />
              <span>
                <span className="block text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(each === "bring" ? "bring.title" : "stashWay.title")}</span>
                {/* From no branch there is no way back that takes them out. */}
                <span className={LOOK.wayNote}>{t(each === "bring" ? "bring.note" : seen.branch === null ? "stashWay.note" : "stashWay.noteBack")}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        {wasSaved ? (
          <>
            <Button size="sm" variant="outline" data-testid="git-switch-again" onClick={() => onAgain(goal)}>{t("switchAgain")}</Button>
            <Button size="sm" data-testid="git-see-files" onClick={see}>{t("seeFiles")}</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" onClick={onCancel}>{t(offers.kind === "nothing" ? "close" : "cancel")}</Button>
            {offers.kind === "nothing" ? null : (
              <Button size="sm" data-testid="git-switch-go" onClick={() => onGo(goes)}>{t(goes === "stash" ? "stashAndSwitch" : total > 0 ? "bringAndSwitch" : "switch")}</Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
