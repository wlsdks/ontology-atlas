import { useId, useState } from "react";
import { useTranslations } from "use-intl";

import type { ChangesGo } from "@/shared/lib/git/repository/branch-acts";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { useRovingRadioGroup } from "@/shared/lib/keyboard/use-roving-radio-group";
import { RadioDot, radioRowClass } from "@/shared/ui/fields/radio-row";
import { Dialog } from "@/shared/ui/surfaces/dialog";

import { nameOf } from "../../lib/file-names";
import { branchOf, type SwitchQuestion as Question } from "../../model/branch-acts";
import { LineCounts } from "../files/LineCounts";

/** The question names this many files and counts the rest. */
const FILES_NAMED = 5;
const WAYS: readonly ChangesGo[] = ["bring", "stash"];
const WAY_WORDS = { bring: "bring", stash: "stashWay" } as const;

/** Every ground, ink and measure of the question, in this one place. */
const LOOK = {
  box: "w-[min(480px,calc(100vw-2rem))] border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-5",
  title: "text-title leading-title font-[var(--font-weight-strong)] text-pretty text-[color:var(--color-text-primary)]",
  body: "mt-1.5 text-body text-pretty text-[color:var(--color-text-secondary)]",
  file: "flex min-h-5.5 items-center gap-4 font-mono text-label text-[color:var(--color-text-secondary)]",
  more: "flex min-h-5.5 items-center text-label text-[color:var(--color-text-tertiary)]",
  wayNote: "mt-0.5 block text-body font-normal text-[color:var(--color-text-tertiary)]",
} as const;

/** Asked once before a switch that touches uncommitted files, or that goes while an agent is open in this folder. */
export function SwitchQuestion({ asked, onGo, onCancel }: { asked: Question | null; onGo: (way: ChangesGo) => void; onCancel: () => void }) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  if (asked !== null && asked !== last) setLast(asked);
  return (
    <Dialog open={asked !== null} onClose={onCancel} labelledBy={id} testId="git-switch-question" className={LOOK.box}>
      {last ? <Asked key={branchOf(last.goal) + last.offers.kind} titleId={id} asked={last} onGo={onGo} onCancel={onCancel} /> : null}
    </Dialog>
  );
}

function Asked({ titleId, asked, onGo, onCancel }: { titleId: string; asked: Question; onGo: (way: ChangesGo) => void; onCancel: () => void }) {
  const t = useTranslations("atlasGit.act");
  const { goal, files, total, hasOpenAgent, offers } = asked;
  const branch = branchOf(goal);
  const [way, setWay] = useState<ChangesGo>("bring");
  const { groupProps, itemProps } = useRovingRadioGroup({ value: way, values: WAYS, onChange: setWay });
  const about = offers.kind === "both" ? null : offers.files;
  const asksWay = about === null && total > 0;
  const goes: ChangesGo = offers.kind === "only-stash" ? "stash" : asksWay ? way : "bring";
  const count = about?.length ?? total;
  const says = { "only-stash": "inWay", "only-bring": "notKept", nothing: "blocked" } as const;
  const title = offers.kind !== "both" ? t(`${says[offers.kind]}Title`, { count }) : asksWay ? t("askTitle", { count }) : t("askOpenTitle", { branch });
  const body =
    offers.kind === "nothing" && !offers.isIgnored
      ? t("blockedNotKeptBody", { count })
      : offers.kind !== "both"
        ? t(`${says[offers.kind]}Body`, { count })
        : asksWay
          ? t.rich("askBody", { branch, b: (words) => <span className="font-mono">{words}</span> })
          : null;
  const named = about ?? files.map(({ path }) => path);
  const left = count - Math.min(named.length, FILES_NAMED);
  return (
    <>
      <h2 id={titleId} className={LOOK.title}>{title}</h2>
      {body !== null ? <p className={LOOK.body}>{body}</p> : null}
      {hasOpenAgent ? <p data-testid="git-switch-agent" className={LOOK.body}>{t("askOpenAgent", { branch })}</p> : null}
      {named.length > 0 ? (
        <ul className="mt-3">
          {named.slice(0, FILES_NAMED).map((path) => {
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
                <span className="block text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(`${WAY_WORDS[each]}.title`)}</span>
                <span className={LOOK.wayNote}>{t(`${WAY_WORDS[each]}.note`)}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>{t(offers.kind === "nothing" ? "close" : "cancel")}</Button>
        {offers.kind === "nothing" ? null : <Button size="sm" data-testid="git-switch-go" onClick={() => onGo(goes)}>{t(goes === "stash" ? "stashAndSwitch" : "switch")}</Button>}
      </div>
    </>
  );
}
