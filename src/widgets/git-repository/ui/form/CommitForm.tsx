import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Button, Checkbox, RowDisclosure } from "@/shared/ui";
import { Input, Textarea } from "@/shared/ui/fields/input";

import { firstAndMore } from "../../lib/file-names";
import { saidAfterAnEdit, type NextCommit } from "../../model/next-commit";
import type { CommitName } from "../../model/use-commit-name";
import { CommitNameFields } from "./CommitNameFields";
import { CommitNameLine } from "./CommitNameLine";
import { CommitRefused, isRefusal } from "./CommitRefused";
import { CommitRunning } from "./CommitRunning";
import { FormSentence, SentencePress } from "./FormSentence";
import { StillStaged } from "./StillStaged";

/** What Commit waits for, the first that holds. An empty title is none of them: the press says it. */
type Waits = "run" | "branch" | "files" | "stale" | "name";

export interface CommitFormProps {
  next: NextCommit;
  /** Its run waits for another change of the repository. */
  isWaiting: boolean;
  onChange: (change: Partial<NextCommit>) => void;
  branch: string | null;
  isDetached: boolean;
  /** How many files go in. */
  ticked: number;
  /** Of those, the ones whose lines on the screen are out of date. */
  stalePaths: readonly string[];
  /** This branch has a remote to go to. */
  canPush: boolean;
  skipsPushHook: boolean;
  name: CommitName;
  titleRef: RefObject<HTMLInputElement | null>;
  /** What the last commit came to, where it was made. */
  made: ReactNode;
  onCommit: () => void;
  onStop: () => void;
  onReadAgain: () => void;
  /** Brings the person to the files' ticks. */
  onChooseFiles: () => void;
}

/** Where the next commit is written, and what the press came to, right under it. */
export function CommitForm({
  next, isWaiting, onChange, branch, isDetached, ticked, stalePaths, canPush, skipsPushHook, name, titleRef, made, onCommit, onStop, onReadAgain, onChooseFiles,
}: CommitFormProps) {
  const t = useTranslations("atlasGit");
  const { title, description, run, said } = next;
  const [needsTitle, setNeedsTitle] = useState(false);
  const bodyId = useId();
  const nameId = useId();
  const formRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const intent = useFocusIntent();
  const isRunning = run !== null;
  const showsRun = run?.isShown === true;
  const waits: Waits | null = isRunning ? "run" : isDetached ? "branch" : ticked === 0 ? "files" : stalePaths.length > 0 ? "stale" : name.isMissing || name.isUnset ? "name" : null;
  const isTitleNeeded = waits === null && title.trim() === "" && (needsTitle || (said?.kind === "answered" && said.answer.state === "noSubject"));

  const press = () => {
    switch (waits) {
      case "files":
        return onChooseFiles();
      case "stale":
        return formRef.current?.querySelector<HTMLElement>("[data-read-again]")?.focus();
      case "name": {
        const { name: who, email } = name.words;
        const at = name.isUnset && who.trim() && email.trim() ? "set" : who.trim() ? "email" : "name";
        return formRef.current?.querySelector<HTMLElement>(`[data-testid="git-name-${at}"]`)?.focus();
      }
      case "run":
      case "branch":
        return undefined;
    }
    if (title.trim() === "") {
      setNeedsTitle(true);
      titleRef.current?.focus();
      return undefined;
    }
    return onCommit();
  };
  const write = (words: Partial<Pick<NextCommit, "title" | "description">>) => onChange({ ...words, said: saidAfterAnEdit(said) });
  /** Once it is drawn; a line that says something else by then leaves the title. */
  const focusIn = (testId: string) => intent.focus(() => formRef.current?.querySelector<HTMLElement>(`[data-testid="${testId}"]`) ?? titleRef.current);

  const again = (
    <SentencePress data-read-again="" onClick={onReadAgain}>
      {t("files.again")}
    </SentencePress>
  );
  const isStale = stalePaths.length > 0;
  const refusedOver = said?.kind === "answered" && said.answer.state === "changed" ? said.answer.paths : [];
  /** The refusal names every file that *Read again* renews. With one it does not name, the line under it names them. */
  const saysChanged = isStale && stalePaths.every((path) => refusedOver.includes(path));
  const refusal = said && isRefusal(said) ? <CommitRefused said={said} branch={branch} readAgain={saysChanged ? again : null} /> : null;
  const hasRefusal = refusal !== null && !(said?.kind === "answered" && said.answer.state === "branchMoved" && branch === null);
  const areFieldsOpen = name.isMissing || name.isChanging;
  const saysName = (name.identity?.draw || name.said?.kind === "set") && !areFieldsOpen && !isDetached && ticked > 0;
  const saysSkip = next.pushesToo && canPush && skipsPushHook && !isDetached && ticked > 0;
  /** Under what the last press came to: what the next one waits for. */
  const line = isDetached && !hasRefusal ? (
    <div>
      <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("detached.title")}</p>
      <FormSentence>{t("detached.body")}</FormSentence>
    </div>
  ) : isStale && !saysChanged ? (
    <FormSentence ink="warning" title={stalePaths.join("\n")} press={again}>
      {t("commit.waitsStale", firstAndMore(stalePaths))}
    </FormSentence>
  ) : ticked === 0 && !made && !hasRefusal ? (
    <FormSentence>{t("commit.pickFiles")}</FormSentence>
  ) : null;
  /** Whose the next commit is and what its push leaves out, whatever the last one came to. */
  const about = saysName || saysSkip ? (
    <div className="flex flex-col gap-2">
      {saysName ? (
        <CommitNameLine
          name={name}
          onChange={() => {
            name.change();
            focusIn("git-name-name");
          }}
        />
      ) : null}
      {saysSkip ? <FormSentence>{t("bar.pushSkipsHook")}</FormSentence> : null}
    </div>
  ) : null;
  const showsMade = made !== null && !hasRefusal;
  const stillStaged = said?.kind === "answered" && "stillStaged" in said.answer && said.answer.state !== "committed" ? said.answer.stillStaged : [];

  const addBody = (
    <SentencePress
      data-testid="git-add-description"
      onClick={() => {
        onChange({ description: "" });
        intent.focus(bodyRef);
      }}
    >
      {t("commit.addBody")}
    </SentencePress>
  );
  const running = showsRun ? <CommitRunning run={run} isWaiting={isWaiting} /> : null;
  const offersBody = description === null && !showsRun;
  return (
    <div
      ref={formRef}
      data-testid="git-commit-place"
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || isImeComposing(event)) return;
        event.preventDefault();
        if (!event.repeat) press();
      }}
      className="shrink-0 pb-3"
    >
      <Input
        ref={titleRef}
        size="lg"
        leads
        aria-label={t("messageLabel")}
        placeholder={t("messageLabel")}
        data-testid="git-commit-title"
        value={title}
        readOnly={isRunning}
        error={isTitleNeeded ? t("commit.subjectNeeded") : undefined}
        onChange={(event) => {
          if (event.target.value.trim() !== "") setNeedsTitle(false);
          write({ title: event.target.value });
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.metaKey || event.ctrlKey || isImeComposing(event)) return;
          event.preventDefault();
          if (!event.repeat) press();
        }}
        className="w-full"
      />
      <RowDisclosure open={description !== null} id={bodyId} className="pt-2">
        <Textarea
          ref={bodyRef}
          rows={3}
          leads
          aria-label={t("commit.body")}
          placeholder={t("commit.body")}
          data-testid="git-commit-description"
          value={description ?? ""}
          readOnly={isRunning}
          onChange={(event) => write({ description: event.target.value })}
        />
      </RowDisclosure>
      {offersBody ? <div className="mt-2 -mb-1 hidden h-7 items-center @max-[1036px]/git:flex">{addBody}</div> : null}
      {/* Under 1100 the three do not fit beside each other, so the words take the row *Add description* leaves. */}
      {showsRun && description === null ? <div className="mt-2 -mb-1 hidden h-7 items-center @max-[1036px]/git:flex">{running}</div> : null}
      <div className="mt-3 flex h-8 items-center gap-3.5">
        <Button size="sm" waiting={waits !== null && !(waits === "run" && !showsRun)} data-testid="git-commit" onClick={press} className="shrink-0">
          {ticked === 0 ? t("confirmButton") : t("files.commit", { count: ticked })}
        </Button>
        {showsRun ? (
          <span className={cn("flex min-w-0 flex-1", description === null && "@max-[1036px]/git:hidden")}>{running}</span>
        ) : canPush ? (
          <Checkbox
            label={t("pushOptIn")}
            checked={next.pushesToo}
            onChange={(event) => onChange({ pushesToo: event.target.checked })}
            className="text-body whitespace-nowrap"
          />
        ) : null}
        {showsRun && run.step === "commit" ? (
          <Button size="sm" variant="outline" data-testid="git-commit-stop" onClick={onStop} className="ml-auto shrink-0">
            {t("commit.stop")}
          </Button>
        ) : null}
        {offersBody ? <span className="ml-auto shrink-0 @max-[1036px]/git:hidden">{addBody}</span> : null}
      </div>
      <div role="alert">
        {hasRefusal ? <div className="flex flex-col gap-2 pt-3">{refusal}<StillStaged paths={stillStaged} /></div> : null}
      </div>
      <div role="status">{showsMade ? <div className="pt-3">{made}</div> : null}</div>
      {line ? <div className="pt-3">{line}</div> : null}
      {about ? <div className="pt-3">{about}</div> : null}
      <RowDisclosure open={areFieldsOpen} id={nameId} className="pt-3">
        <CommitNameFields
          name={name}
          onCancel={() => {
            name.cancel();
            focusIn("git-name-change");
          }}
          onSet={() => focusIn("git-name-undo")}
        />
      </RowDisclosure>
    </div>
  );
}
