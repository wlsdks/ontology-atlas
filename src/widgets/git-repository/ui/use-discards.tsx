import { useMemo, type RefObject } from "react";
import { useTranslations } from "use-intl";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import { gitShowTrashed, type GitHeldAct, type GitHeldFile } from "@/shared/lib/git/repository/discard";
import { useRevealFailure } from "@/shared/lib/failures/reveal-failure";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { Button, useToast } from "@/shared/ui";

import { nameOf } from "../lib/file-names";
import { fileActs, heldBeside, putBackOf, standsAlone, type FileSaid, type SettleQuestion } from "../model/file-acts";
import { abortDone, mergeActs } from "../model/merge-acts";
import { goneFile, type PaneFile } from "../model/pane-file";
import { useFileActs } from "../model/use-file-acts";
import { DiscardQuestion } from "./pane/DiscardQuestion";
import { FileSentence, type FileSentencePresses } from "./pane/FileSentence";
import type { PaneHandle } from "./pane/LinesPane";

/** One stands in every heading, so it rests below the names; under the pointer and the focus it is any other press. */
const RESTS_QUIET =
  "border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)] shadow-none hover:text-[color:var(--color-text-primary)] hover:shadow-[inset_0_1px_0_var(--color-overlay-2)] focus-visible:border-[color:var(--color-overlay-3)] focus-visible:text-[color:var(--color-text-primary)]";

/**
 * Rust refuses these: the staged text and the file's own are two, and one would be lost. A renamed file
 * can be staged whole with the last commit's text, which the row does not tell. The press asks in any case.
 */
const isStagedApart = (row: GitChangedRow) => row.staged === "partly" && row.oldPath === null;

/**
 * Discard, its question and what came of it, in the pane where the file stands, and the files that can
 * still be put back. `listed` are the files the tab shows.
 */
export function useDiscards({ vaultPath, listed, isCommitOpen, canPress, stampOf, chosenOf, readAgain, linesRef, sectionRef, onOpen, onActed, onRenew, onShowInFolder, onBack }: {
  vaultPath: string;
  listed: readonly PaneFile[];
  /** A commit the person opened stands in the pane. */
  isCommitOpen: boolean;
  /** Not while a commit runs: it holds the files as they were shown. */
  canPress: boolean;
  stampOf: (row: GitChangedRow) => string;
  /** What the person chose about the file for the next commit, `null` while Rust's proposal stands. */
  chosenOf: (row: GitChangedRow) => boolean | null;
  readAgain: () => Promise<unknown>;
  linesRef: RefObject<PaneHandle | null>;
  sectionRef: RefObject<HTMLElement | null>;
  onOpen: (path: string) => void;
  /** A press here is the next act for what stood beside others. */
  onActed: () => void;
  onRenew: (path: string) => void;
  onShowInFolder: (path: string) => void;
  /** A file is back: what had been chosen about it holds again. */
  onBack: (path: string, chosen: boolean | null) => void;
}) {
  const t = useTranslations("atlasGit");
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const intent = useFocusIntent();
  const { asked: question, settling, said, held, isActing, ask, cancel, discard, putBack, settle, leaveAsItIs, readHeld } = useFileActs(vaultPath, readAgain);
  const aborted = abortDone(mergeActs.use(vaultPath)[0])?.putBack ?? null;
  const [isHeldOpen, setHeldOpen] = useArrivalMemory(`${vaultPath}:git-held-open`, false);
  const isListed = (path: string) => listed.some((row) => row.path === path);
  const asked = !isCommitOpen && question && isListed(question.file.path) ? question : null;
  const inPane = said?.from === null ? said : null;
  /** Said of a file the list no longer has: it stands where the file stood. */
  const alone = inPane && standsAlone(inPane) && !isListed(inPane.path) ? inPane : null;

  const files = useMemo(() => {
    const all = [...listed];
    if (alone) all.splice(alone.at, 0, goneFile(alone.path));
    return all;
  }, [listed, alone]);

  const onAsk = async (file: PaneFile) => {
    const { row, path } = file;
    if (!row) return;
    await ask({ path, oldPath: row.oldPath, stamp: stampOf(row) }, row.change, listed.indexOf(file));
    if (fileActs.of(vaultPath).asked?.file.path === path) linesRef.current?.focusIn(path, "cancel");
  };
  const onCancel = () => {
    if (!asked) return;
    cancel();
    linesRef.current?.focusIn(asked.file.path, "discard");
  };
  const onDiscard = async () => {
    const at = listed.findIndex((each) => each.path === asked?.file.path);
    const row = listed[at]?.row;
    if (!row) return;
    await discard(at, chosenOf(row));
    const isGone = fileActs.of(vaultPath).said?.kind === "discarded";
    if (isGone) onActed();
    intent.step(() => {
      linesRef.current?.bringUp(row.path);
      linesRef.current?.focusIn(row.path, isGone ? "result" : "discard");
      return true;
    });
  };
  const readHeading = (path: string) =>
    intent.step(() => {
      linesRef.current?.focusHeading(path);
      return linesRef.current !== null;
    });
  const onPutBack = async (of: FileSaid) => {
    const number = putBackOf(of);
    if (number === null) return;
    const deletes = of.kind === "discarded" && of.question.change === "deleted";
    const back = await putBack({ number, act: number, path: of.path, at: of.at, from: null, isQuiet: deletes });
    if (!back) return;
    onBack(of.path, back.chosen);
    onOpen(of.path);
    readHeading(of.path);
  };
  /** All the edits an aborted merge took, by its one press. */
  const onPutBackAborted = async (act: number, paths: readonly string[]): Promise<boolean> => {
    const path = paths[0] ?? "";
    const back = await putBack({ number: act, act, path, at: 0, from: null, isQuiet: paths.length > 1 });
    if (!back) return false;
    onOpen(path);
    readHeading(path);
    return true;
  };
  const onPutBackHeld = async (act: GitHeldAct, file: GitHeldFile) => {
    const pressesNow = () => [...(sectionRef.current?.querySelectorAll<HTMLElement>("[data-held-press]") ?? [])];
    const at = held.flatMap((each) => each.files).findIndex((each) => each.putBack === file.putBack);
    const back = await putBack({ number: file.putBack, act: act.putBack, path: file.path, at: 0, from: file.putBack, isQuiet: file.wasDeleted });
    if (!back) return;
    onBack(file.path, back.chosen);
    onOpen(file.path);
    // The pressed one is gone: on to the next, for a person may want several.
    if (fileActs.of(vaultPath).held.length === 0) readHeading(file.path);
    else intent.focus(() => pressesNow()[Math.min(at, pressesNow().length - 1)], { preventScroll: true });
  };
  const presses: FileSentencePresses = {
    onPutBack: (of) => void onPutBack(of),
    onShowTrashed: (trashed) => void gitShowTrashed(vaultPath, trashed).catch((error: unknown) => toast.show(revealFailure(error), "error")),
    onReadAgain: (path) => {
      fileActs.change(vaultPath, { said: null });
      onRenew(path);
      linesRef.current?.focusIn(path, "discard");
    },
    onShowInFolder,
  };

  const sentence = (of: FileSaid) => <FileSentence vaultPath={vaultPath} said={of} presses={presses} />;
  const roleOf = (of: FileSaid) => (of.kind === "discarded" || of.kind === "sideTaken" || of.kind === "putBack" ? "status" : "alert");
  return {
    files,
    isActing,
    isAsking: asked !== null,
    /** A result stands in the pane although no file is left. */
    hasResult: alone !== null,
    onCancel,
    settling,
    settle: async (question: SettleQuestion, mayReplace: boolean) => {
      onActed();
      await settle(question, listed.findIndex((each) => each.path === question.path), mayReplace);
    },
    leaveAsItIs,
    readHeld,
    onPutBackAborted,
    paneActs: {
      asked: asked?.file.path ?? null,
      press: (file: PaneFile) =>
        file.row?.canDiscard && canPress && asked?.file.path !== file.path ? (
          <Button
            variant="outline"
            size="xs"
            waiting={isStagedApart(file.row)}
            className={isStagedApart(file.row) ? undefined : RESTS_QUIET}
            data-focus="discard"
            aria-label={`${t("discardButton")} ${nameOf(file.path)}`}
            onClick={() => void onAsk(file)}
          >
            {t("discardButton")}
          </Button>
        ) : null,
      under: (file: PaneFile) => (
        <>
          <DiscardQuestion question={asked?.file.path === file.path ? asked : null} isActing={isActing} onDiscard={() => void onDiscard()} onCancel={onCancel} />
          {inPane?.path === file.path && asked?.file.path !== file.path ? (
            <div role={roleOf(inPane)} data-testid="git-file-said" className="pr-(--git-edge) pb-4 pl-(--name-edge)">
              <div className="max-w-(--git-measure)">{sentence(inPane)}</div>
            </div>
          ) : null}
        </>
      ),
      instead: () =>
        alone ? (
          <div role={roleOf(alone)} data-testid="git-file-said" className="py-4.5 pr-(--git-edge) pl-6 @max-fold/page:pl-(--git-edge)">
            {sentence(alone)}
          </div>
        ) : null,
      saysStale: (file: PaneFile) => inPane?.path === file.path && inPane.kind === "notDiscarded" && inPane.why.state === "changed",
    },
    held: { isOpen: isHeldOpen, onOpen: setHeldOpen, vaultPath, acts: heldBeside(held, isCommitOpen ? null : inPane, aborted), said, presses, onPutBack: (act: GitHeldAct, file: GitHeldFile) => void onPutBackHeld(act, file) },
  };
}
