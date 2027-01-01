import type { ReactNode, RefObject } from "react";

import type { CommitName } from "@/features/commit-author";
import { useTurnWait } from "@/shared/lib/git/repository/turn-wait";
import type { GitStopped } from "@/shared/lib/git/repository/merge";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";

import { finishMerge, stopCommit } from "../../model/commit-press";
import { openConflicts } from "../../model/conflicts";
import { fileActs } from "../../model/file-acts";
import { abortDone, mergeActs } from "../../model/merge-acts";
import { changeNextCommit, type NextCommit } from "../../model/next-commit";
import { takenAlong } from "../../model/others-at-stop";
import type { RepositoryRead } from "../../model/read-changes";
import { useMergeActs } from "../../model/use-merge-acts";
import { MergeAborted } from "./MergeAborted";
import { StoppedAct } from "./StoppedAct";
import { StoppedMerge, type MergeCame } from "./StoppedMerge";

const ABORT = '[data-testid="git-merge-abort"]';

/** What stands in the form's place while Git is stopped, and what an abort leaves there. */
export function useStoppedMerge({ vaultPath, came, stopped, shown, name, mismatch, next, placeRef, isActing, readAgain, onFirstOpen, onPutBack }: {
  vaultPath: string;
  came: MergeCame | null;
  stopped: GitStopped | null;
  shown: RepositoryRead | null;
  name: CommitName;
  mismatch: ReactNode;
  next: NextCommit;
  placeRef: RefObject<HTMLElement | null>;
  /** A file of the merge is being settled. */
  isActing: boolean;
  readAgain: () => Promise<unknown>;
  /** *Finish merge* waits: the first file that is still open. */
  onFirstOpen: (path: string) => void;
  /** Answers whether the edits are back. */
  onPutBack: (putBack: number, paths: readonly string[]) => Promise<boolean>;
}) {
  const merge = useMergeActs(vaultPath, readAgain);
  const intent = useFocusIntent();
  const { run, notFinished } = next;
  const branch = shown?.branch ?? null;
  const takes = shown && takenAlong(shown);
  const isWaiting = useTurnWait(vaultPath)?.waiting.includes("commit") ?? false;
  const focusIn = (find: string) => intent.focus(() => placeRef.current?.querySelector<HTMLElement>(find), { preventScroll: true });
  const forgetSaid = () => {
    fileActs.change(vaultPath, { asked: null, settling: null, said: null });
    changeNextCommit(vaultPath, { notFinished: null });
  };
  const onAskAbort = async () => {
    if (run || merge.isActing || isActing) return;
    forgetSaid();
    await merge.ask();
    if (mergeActs.of(vaultPath).asked) focusIn('[data-focus="cancel"]');
  };
  const onCancel = () => {
    merge.cancel();
    focusIn(ABORT);
  };
  const onAbort = async () => {
    await merge.abort();
    // With nothing to put back the next thing to do is a commit, or a look among the past ones.
    focusIn(abortDone(mergeActs.of(vaultPath)) ? '[data-focus="result"], input' : ABORT);
  };
  const onFinish = () => {
    if (!stopped || run || merge.isActing || isActing) return;
    const first = openConflicts(stopped)[0];
    if (first) return onFirstOpen(first.path);
    merge.forget();
    forgetSaid();
    name.forgetSaid();
    void finishMerge(vaultPath, { files: stopped.files, named: takes, runsHooks: shown?.hooks.commit ?? false, branch, showAgain: readAgain });
  };
  const done = abortDone(merge);
  return {
    place: !stopped ? null : stopped.operation !== "merge" ? (
      <StoppedAct stopped={stopped} operation={stopped.operation} />
    ) : (
      <StoppedMerge
        stopped={stopped}
        came={came}
        takes={takes}
        branch={branch}
        name={name}
        mismatch={mismatch}
        run={run}
        isWaiting={isWaiting}
        notFinished={notFinished}
        abortAsked={merge.asked}
        abortSaid={merge.said}
        isActing={merge.isActing || isActing}
        onFinish={onFinish}
        onStop={() => stopCommit(vaultPath)}
        onAskAbort={() => void onAskAbort()}
        onAbort={() => void onAbort()}
        onCancel={onCancel}
      />
    ),
    aborted: done ? (
      <MergeAborted done={done} onPutBack={(putBack, paths) => void onPutBack(putBack, paths).then((isBack) => isBack && merge.forget())} />
    ) : null,
    /** Set while the question stands. */
    onCancel: merge.asked && stopped ? onCancel : null,
    forget: merge.forget,
    /** A result with nothing left to do goes with the next word typed. */
    forgetPlain: () => done?.putBack === null && merge.forget(),
  };
}
