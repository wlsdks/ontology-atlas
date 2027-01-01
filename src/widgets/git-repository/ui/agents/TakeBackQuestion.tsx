import { useId, useRef, useState } from "react";

import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button, Checkbox, Disclosure } from "@/shared/ui";

import type { ChangedByRequest } from "@/shared/contract/agent-changes";
import type { GoesBack, PlannedFolder } from "../../lib/agents/planned";
import type { AskedBack, TakeBack } from "../../model/agents/use-take-back";
import { QUESTION } from "../acts/question-look";
import { QuestionWindow } from "../acts/QuestionWindow";
import { QUESTION_ACTS, useFirstPress } from "../acts/use-first-press";
import { ShownLines } from "./ShownLines";
import { useAgentsWords } from "./use-agents-words";

/** An answer this quick is shown at once, without the look before it. */
const QUICK_ANSWER_MS = 200;

/** Asked beside one task, whose folder goes without saying. */
export interface OfTask {
  folder: string;
  /** What to say of the task's files that are not among `named`. */
  saysOfOthers: (named: ReadonlySet<string>) => string | null;
}

/** Asked before what agents changed is taken back: each file with the very lines that would change. */
export function TakeBackQuestion({ takeBack, requests, ofTask }: { takeBack: TakeBack; requests: readonly ChangedByRequest[]; ofTask?: OfTask }) {
  const id = useId();
  const { asked } = takeBack;
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  if (asked !== null && asked !== last) setLast(asked);
  const isLongLook = useDelayedVisible(asked !== null && asked.answer === null, QUICK_ANSWER_MS);
  /** It stands on while another folder is looked at. */
  const [stands, setStands] = useState(false);
  const isOpen = asked !== null && (asked.answer !== null || isLongLook || stands);
  if (stands !== isOpen) setStands(isOpen);
  return (
    <QuestionWindow open={isOpen} onClose={takeBack.cancel} titleId={id} testId="git-take-back-question">
      {last ? <Asked titleId={id} asked={last} takeBack={takeBack} requests={requests} ofTask={ofTask} /> : null}
    </QuestionWindow>
  );
}

function Asked({ titleId, asked, takeBack, requests, ofTask }: { titleId: string; asked: AskedBack; takeBack: TakeBack; requests: readonly ChangedByRequest[]; ofTask?: OfTask }) {
  const { t } = useAgentsWords();
  const failureOf = useFailureLookup();
  const root = useRef<HTMLDivElement>(null);
  useFirstPress(root, asked.picked);
  const { answer, bringsBack, isPressed } = asked;
  const folders = answer?.kind === "planned" ? answer.folders : [];
  const goes = folders.reduce((sum, { goes: files }) => sum + files.length, 0);
  const stays = folders.reduce((sum, { stays: files }) => sum + files.length, 0);
  const named = new Set(folders.flatMap((folder) => [...folder.goes, ...folder.stays].map(({ path }) => path)));
  const others = ofTask && goes > 0 && !bringsBack ? ofTask.saysOfOthers(named) : null;
  const key = bringsBack ? "bringBack" : "takeBack";
  const title = answer === null ? t("ask.looking") : answer.kind === "refused" ? t("ask.refused") : goes === 0 ? t("ask.nothing") : t(`ask.${key}`, { count: goes });
  const sentence = answer === null ? null : answer.kind === "refused" ? (failureOf(answer.failure.code) ?? t("ask.refusedBody")) : goes === 0 ? (stays === 0 ? t("ask.nothingBody") : null) : t(`ask.${key}Body`);
  return (
    <div ref={root}>
      <div aria-live="polite">
        <h2 id={titleId} className={QUESTION.title}>{title}</h2>
        {sentence === null ? null : <p className={QUESTION.sentence}>{sentence}</p>}
      </div>
      {folders.map((folder) => (
        <OneFolder key={folder.folder} folder={folder} isNamed={folders.length > 1 || (ofTask ? folder.folder !== ofTask.folder : !folder.isHere)} requests={requests} />
      ))}
      {others === null ? null : <p data-testid="git-take-back-others" className="pt-3 text-body text-[color:var(--color-text-tertiary)]">{others}</p>}
      {asked.hasOwnFolder ? (
        <Checkbox
          className="mt-5"
          tone="quiet"
          label={t("ask.here")}
          checked={asked.place === "here"}
          disabled={isPressed}
          onChange={(event) => takeBack.setPlace(event.target.checked ? "here" : "where-it-worked")}
        />
      ) : null}
      <div {...QUESTION_ACTS} className={QUESTION.acts}>
        <Button size="sm" variant={goes === 0 ? "outline" : "ghost"} disabled={isPressed} onClick={takeBack.cancel}>{t(goes === 0 && answer !== null ? "ask.close" : "ask.cancel")}</Button>
        {answer?.kind === "refused" ? <Button size="sm" onClick={takeBack.again}>{t("ask.again")}</Button> : null}
        {goes === 0 ? null : <Button size="sm" data-testid="git-take-back-go" busy={isPressed} onClick={() => void takeBack.go()}>{t(`ask.${key}Go`)}</Button>}
      </div>
    </div>
  );
}

function OneFolder({ folder: { folder, goes, stays, asTheyAre }, isNamed, requests }: { folder: PlannedFolder; isNamed: boolean; requests: readonly ChangedByRequest[] }) {
  const words = useAgentsWords(requests);
  const { t } = words;
  const happens = ({ kind }: GoesBack) => (kind === "removed" ? t("ask.removed") : kind === "made-again" ? t("ask.madeAgain") : null);
  const whyOf = ({ why }: PlannedFolder["stays"][number]) => {
    if (why.kind === "not-copied") return t("ask.notCopied");
    if (why.kind === "holds-a-secret") return t("ask.holdsASecret");
    if (why.kind === "has-another-name") return t("ask.hasAnotherName");
    const by = requests.find(({ id }) => why.by.includes(id));
    const key = why.kind === "also-written" ? "alsoWritten" : "changedSince";
    return by ? t(`ask.${key}By`, { agent: words.agent(by.agent), when: words.askedAt(by) }) : t(`ask.${key}`);
  };
  return (
    <section data-testid="git-take-back-folder" className="mt-5">
      {isNamed ? <h3 className="pb-1 text-label [overflow-wrap:anywhere] text-[color:var(--color-text-tertiary)]">{t("ask.inFolder", { folder })}</h3> : null}
      <ul>
        {goes.map(({ path, becomes }) => (
          <li key={path} data-path={path} data-becomes={becomes.kind} className="py-1">
            <Disclosure
              summary={
                <span className="flex min-w-0 items-baseline gap-3">
                  <span className="min-w-0 text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{path}</span>
                  {happens(becomes) === null ? null : <span className="shrink-0 text-label">{happens(becomes)}</span>}
                </span>
              }
            >
              <ShownLines path={path} shows={becomes.shows} />
            </Disclosure>
          </li>
        ))}
      </ul>
      {stays.length === 0 ? null : (
        <>
          <h4 className="pt-3 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("ask.stays", { count: stays.length })}</h4>
          <ul>
            {stays.map((file) => (
              <li key={file.path} data-path={file.path} data-becomes="stays" className="py-1 text-body [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">
                {file.path}
                <span className="block text-label text-[color:var(--color-text-tertiary)]">{whyOf(file)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {asTheyAre === 0 ? null : <p className="pt-3 text-body text-[color:var(--color-text-tertiary)]">{t("ask.asTheyAre", { count: asTheyAre })}</p>}
    </section>
  );
}
