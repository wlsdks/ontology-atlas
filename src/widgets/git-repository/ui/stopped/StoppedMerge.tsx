import { useId, useRef, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { type CommitName, CommitNameFields, CommitNameLine, FormSentence } from "@/features/commit-author";
import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import type { GitStopped } from "@/shared/lib/git/repository/merge";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { Button, RowDisclosure } from "@/shared/ui";

import type { BranchSaid } from "../../model/branch-acts";
import { openConflicts } from "../../model/conflicts";
import type { AbortAsked, AbortSaid } from "../../model/merge-acts";
import type { CommitRun, CommitSaid } from "../../model/next-commit";
import { CommitRefused, isRefusal } from "../form/CommitRefused";
import { CommitRunning } from "../form/CommitRunning";
import { GitsWords } from "../form/GitsWords";
import { StillStaged } from "../form/StillStaged";
import { AbortQuestion } from "./AbortQuestion";
import { useFileNames } from "../use-file-names";
import { CopyCommands } from "./CopyCommands";
import { NotBack } from "./NotBack";
import { StoppedTitle } from "./StoppedTitle";

export type MergeCame = Pick<Extract<BranchSaid, { kind: "merge-stopped" }>, "because" | "said">;

/** What a terminal does in place of Atlas, where Atlas cannot say what would go. */
const ABORT_COMMAND = "git merge --abort";

/** A merge that waits for the person, in the form's place: finish it or abort it. */
export function StoppedMerge({ stopped, came, takes, branch, name, mismatch, run, isWaiting, notFinished, abortAsked, abortSaid, isActing, onFinish, onStop, onAskAbort, onAbort, onCancel }: {
  stopped: GitStopped;
  /** Why the merge that was pressed here has no commit yet. */
  came: MergeCame | null;
  /** The person's own files that its commit takes along; `null` where they cannot be told apart. */
  takes: readonly string[] | null;
  branch: string | null;
  /** Whose name the merge's commit gets. */
  name: CommitName;
  /** As in the form of a commit. */
  mismatch: ReactNode;
  run: CommitRun | null;
  /** The run waits for another change of the repository. */
  isWaiting: boolean;
  notFinished: CommitSaid | null;
  abortAsked: AbortAsked | null;
  abortSaid: AbortSaid | null;
  /** An act on the merge runs: no other starts. */
  isActing: boolean;
  /** Pressed while files are open too: it brings the person to the first of them. */
  onFinish: () => void;
  onStop: () => void;
  onAskAbort: () => void;
  onAbort: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const namesIn = useFileNames();
  const formRef = useRef<HTMLDivElement | null>(null);
  const intent = useFocusIntent();
  if (abortAsked) return <AbortQuestion asked={abortAsked} isActing={isActing} onAbort={onAbort} onCancel={onCancel} />;
  const open = openConflicts(stopped).length;
  const needsName = name.isMissing || name.isUnset;
  const areFieldsOpen = name.isMissing || name.isChanging;
  const focusIn = (testId: string) => intent.focus(() => formRef.current?.querySelector<HTMLElement>(`[data-testid="${testId}"]`));
  const showsRun = run !== null && run.shownSinceMs !== null;
  const inTerminal = stopped.abort === "gitTooOld" ? "merge.abortInTerminal" : stopped.abort === "severalHeads" ? "merge.abortSeveral" : null;
  const stillStaged = notFinished?.kind === "answered" && "stillStaged" in notFinished.answer ? notFinished.answer.stillStaged : [];
  return (
    <div ref={formRef} data-testid="git-stopped" className="pb-3">
      <StoppedTitle>{t("merge.title")}</StoppedTitle>
      <WhatIsMerged from={stopped.from} branch={branch} />
      {came !== null && stopped.ready && notFinished === null ? (
        <div role="status" data-testid="git-merge-came" className="mt-2">
          <FormSentence ink="primary">{t(came.because === "no-commit" ? "act.merged.noCommit" : "act.merged.byPerson")}</FormSentence>
          <GitsWords lines={came.said} />
        </div>
      ) : null}
      <div aria-live="polite" className="mt-2">
        {!stopped.ready ? (
          <FormSentence ink="primary">{t("merge.remaining", { count: open })}</FormSentence>
        ) : takes === null ? (
          <FormSentence ink="primary">{t("merge.finishScopeAll")}</FormSentence>
        ) : takes.length > 0 ? (
          <FormSentence ink="warning" title={takes.join("\n")}>{t("merge.finishTakesToo", { names: namesIn(takes) })}</FormSentence>
        ) : (
          <FormSentence ink="primary">{t("merge.finishScope")}</FormSentence>
        )}
      </div>
      <div className="mt-3 flex h-8 items-center gap-3">
        <Button size="sm" waiting={!stopped.ready || needsName || showsRun || isActing} data-testid="git-merge-finish" onClick={() => (stopped.ready && needsName ? focusIn(name.isMissing ? "git-name-name" : "git-name-set") : onFinish())} className="shrink-0">
          {t("merge.finish")}
        </Button>
        {showsRun ? (
          <>
            <CommitRunning run={run} isWaiting={isWaiting} />
            <Button size="sm" variant="outline" data-testid="git-commit-stop" onClick={onStop} className="ml-auto shrink-0">
              {t("commit.stop")}
            </Button>
          </>
        ) : stopped.abort === "offered" ? (
          <Button size="sm" variant="ghost" waiting={isActing || run !== null} data-testid="git-merge-abort" onClick={onAskAbort} className="shrink-0">
            {t("merge.abort")}
          </Button>
        ) : null}
      </div>
      {mismatch ? <div className="pt-2">{mismatch}</div> : null}
      {mismatch === null && (name.identity?.draw || name.said?.kind === "set") && !areFieldsOpen ? (
        <div className="pt-2">
          <CommitNameLine
            name={name}
            onChange={() => {
              name.change();
              focusIn("git-name-name");
            }}
          />
        </div>
      ) : null}
      <RowDisclosure open={areFieldsOpen} id={id} className="pt-3">
        <CommitNameFields
          name={name}
          onCancel={() => {
            name.cancel();
            focusIn("git-name-change");
          }}
          onSet={() => focusIn("git-name-undo")}
        />
      </RowDisclosure>
      <div role="alert">
        {notFinished && isRefusal(notFinished) ? (
          <div className="flex flex-col gap-2 pt-2">
            <CommitRefused said={notFinished} branch={branch} />
            <StillStaged paths={stillStaged} />
          </div>
        ) : null}
        {abortSaid ? <div className="pt-2"><NotAborted said={abortSaid} /></div> : null}
      </div>
      {inTerminal ? (
        <div className="pt-4">
          <FormSentence>{t(inTerminal)}</FormSentence>
          <CopyCommands className="mt-3" commands={[{ command: ABORT_COMMAND, label: t("stopped.copyAbort") }]} />
        </div>
      ) : null}
    </div>
  );
}

/** What goes into which branch. With no branch checked out only the bare name stands. */
function WhatIsMerged({ from, branch }: { from: string | null; branch: string | null }) {
  const t = useTranslations("atlasGit");
  if (from === null) return null;
  if (branch === null) {
    return <p title={from} className="mt-1 truncate font-mono text-label leading-body text-[color:var(--color-text-tertiary)]">{from}</p>;
  }
  return (
    <div className="mt-1">
      <FormSentence>{t.rich("merge.merging", { theirs: from, ours: branch, code: (name: ReactNode) => <span className="font-mono">{name}</span> })}</FormSentence>
    </div>
  );
}

/** Why the merge is still here after *Abort merge*. */
function NotAborted({ said }: { said: AbortSaid }) {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  if (said.kind === "failed") return <FormSentence ink="warning">{gitErrorMessage(said.error, lookup)}</FormSentence>;
  const { answer } = said;
  switch (answer.state) {
    case "changed":
      return <FormSentence ink="warning">{t("merge.abortChanged")}</FormSentence>;
    case "locked":
      return <FormSentence ink="warning" title={answer.file}>{t("commit.locked")}</FormSentence>;
    case "refused":
      return (
        <div>
          <FormSentence ink="warning">{t("merge.abortRefused")}</FormSentence>
          {answer.reason ? <GitsWords lines={[answer.reason]} /> : null}
        </div>
      );
    case "notBack":
      return <NotBack came={answer} />;
    case "aborted":
      return null;
  }
}
