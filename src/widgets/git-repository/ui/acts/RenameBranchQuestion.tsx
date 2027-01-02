import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui";
import { KeyMark } from "@/shared/ui/controls/key-mark";
import { Input } from "@/shared/ui/fields/input";

import { CutName } from "../CutName";
import { KEPT_BRANCH_END, QUESTION } from "./question-look";
import { QuestionWindow } from "./QuestionWindow";

export interface RenameAsked {
  branch: string;
  /** It follows a branch of the same name on a remote, which stays there and is let go of. */
  isOnRemote: boolean;
}

interface Answers {
  /** Every local branch, for a name that is taken. */
  names: ReadonlySet<string>;
  /** Why no act can run now; `null` where one can. */
  wait: string | null;
  isBusy: boolean;
  /** Answers why the name cannot be taken. */
  onRename: (branch: string, name: string) => Promise<string | null>;
  onClose: () => void;
}

/** Asks for the new name of a branch, over its own name. */
export function RenameBranchQuestion({ asked, ...answers }: { asked: RenameAsked | null } & Answers) {
  const id = useId();
  /** Its words stay while it closes. */
  const [last, setLast] = useState(asked);
  const [turn, setTurn] = useState(0);
  if (asked !== null && asked !== last) {
    setLast(asked);
    setTurn(turn + 1);
  }
  return (
    <QuestionWindow size="narrow" open={asked !== null} onClose={answers.onClose} titleId={id} testId="git-rename-branch">
      {last ? <Asked key={turn} titleId={id} asked={last} {...answers} /> : null}
    </QuestionWindow>
  );
}

const UNDER_FIELD = "pt-1 text-body text-pretty wrap-anywhere text-[color:var(--color-text-secondary)]";

/** A blank becomes a hyphen in sight, as in the name of a new branch. */
const asBranchName = (typed: string) => typed.trimStart().replace(/\s+/g, "-");

function Asked({ titleId, asked: { branch, isOnRemote }, names, wait, isBusy, onRename, onClose }: { titleId: string; asked: RenameAsked } & Answers) {
  const t = useTranslations("atlasGit.rename");
  const tAct = useTranslations("atlasGit.act");
  const tRefused = useTranslations("atlasGit.refused");
  const [typed, setTyped] = useState(branch);
  const [refusal, setRefusal] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // What comes after the last slash is what a person most often changes.
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(branch.lastIndexOf("/") + 1, branch.length);
  }, [branch]);
  const name = asBranchName(typed).replace(/-+$/, (end) => (branch.endsWith(end) ? end : ""));
  const isTaken = name !== branch && names.has(name);
  const error = isTaken ? tRefused("nameTaken", { branch: name }) : refusal;
  const canRename = name !== "" && name !== branch && !isTaken && wait === null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canRename || isBusy) return;
    const why = await onRename(branch, name);
    if (why === null) onClose();
    else setRefusal(why);
  };
  return (
    <form onSubmit={(event) => void submit(event)}>
      <h2 id={titleId} className={`flex min-w-0 whitespace-pre ${QUESTION.title}`}>{t.rich("title", { branch: () => <CutName name={branch} keepEnd={KEPT_BRANCH_END} /> })}</h2>
      {/* Room for a field and the one line under it, so that line comes and goes without moving the presses. */}
      <div className="mt-3.5 min-h-14">
        <Input
          ref={field}
          size="md"
          aria-label={t("name")}
          data-testid="git-rename-name"
          value={typed}
          error={error}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onChange={(event) => {
            setTyped((event.nativeEvent as InputEvent).isComposing ? event.target.value : asBranchName(event.target.value));
            setRefusal(null);
          }}
          onCompositionEnd={(event) => setTyped(asBranchName(event.currentTarget.value))}
          className="[&_input]:font-mono"
        />
        {error !== null ? null : wait !== null ? (
          <p role="status" data-testid="git-rename-wait" className={UNDER_FIELD}>{wait}</p>
        ) : !isOnRemote ? null : (
          <p data-testid="git-rename-remote" className={UNDER_FIELD}>{t("remoteStays")}</p>
        )}
      </div>
      <div className="mt-4.5 flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onClose}>{tAct("cancel")}</Button>
        <Button size="sm" type="submit" data-testid="git-rename-go" disabled={!canRename} busy={isBusy} className="gap-2">
          {t("go")}
          <KeyMark>↵</KeyMark>
        </Button>
      </div>
    </form>
  );
}
