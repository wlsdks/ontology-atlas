import { useCallback, type ReactNode, type RefObject } from "react";
import { useTranslations } from "use-intl";

import type { GitConflict, GitSettleChoice, GitStopped } from "@/shared/lib/git/repository/merge";
import { Button } from "@/shared/ui";

import { nameOf } from "../../lib/file-names";
import { conflictWord, isDeletedOnce, isWithheld, takesASide, waitsForAnEditor } from "../../model/conflicts";
import { fileActs, type SettleQuestion } from "../../model/file-acts";
import type { PaneFile } from "../../model/pane-file";
import { sideNames } from "../../model/side-names";
import { useConflictLines } from "../../model/use-conflict-lines";
import type { PaneHandle } from "../pane/LinesPane";
import { PaneSentence } from "../pane/PaneSentence";
import type { useDiscards } from "../use-discards";
import { CHOICE } from "./choices";
import { ConflictBody } from "./ConflictBody";
import { HowToResolve } from "./HowToResolve";
import { SettleAsks } from "./SettleAsks";
import { SidePair } from "./SidePair";
import { useSideWords } from "./use-side-words";

const TAKEN = { ours: "ours", theirs: "theirs", keep: "kept", delete: "deleted" } as const;

/** What stands with each file in conflict beside the list: its presses, its two sides, and the choices for it. */
export function useConflicts({ vaultPath, stopped, listReadAtMs, branch, askLines, discards, canPress, linesRef, onEditor }: {
  vaultPath: string;
  stopped: GitStopped | null;
  listReadAtMs: number;
  branch: string | null;
  /** Asks for the lines of the other files near the screen. */
  askLines: (near: readonly PaneFile[]) => void;
  discards: ReturnType<typeof useDiscards>;
  /** Not while the merge is being committed: it holds the files as they were shown. */
  canPress: boolean;
  linesRef: RefObject<PaneHandle | null>;
  onEditor: (path: string) => void;
}) {
  const lines = useConflictLines(vaultPath, listReadAtMs);
  const { settling, isActing } = discards;
  const t = useTranslations("atlasGit");
  const wordsOf = useSideWords();
  const canSettle = stopped?.operation === "merge";
  const names = stopped ? sideNames(stopped, branch) : null;

  const settle = async (question: SettleQuestion, mayReplace: boolean) => {
    if (!canPress || isActing) return;
    await discards.settle(question, mayReplace);
    // The press keeps the focus, but for a question that opens or closes.
    if (fileActs.of(vaultPath).settling) linesRef.current?.focusIn(question.path, "settle-cancel");
    else if (mayReplace) linesRef.current?.focusIn(question.path, question.choice);
  };
  const onCancel = () => {
    if (!settling) return;
    discards.leaveAsItIs();
    linesRef.current?.focusIn(settling.path, settling.choice);
  };
  const press = (file: GitConflict, choice: GitSettleChoice): ReactNode => (
    <Button
      key={choice}
      variant="outline"
      size="xs"
      waiting={!canPress}
      // The question has the choice now. The room stays, so nothing beside it moves.
      className={settling?.path === file.path ? "invisible" : undefined}
      data-focus={choice}
      aria-label={`${t(CHOICE[choice].press)} ${nameOf(file.path)}`}
      aria-pressed={file.settled === TAKEN[choice]}
      onClick={() => void settle({ path: file.path, stamp: file.stamp, choice }, false)}
    >
      {t(CHOICE[choice].press)}
    </Button>
  );
  const word = (file: GitConflict) => {
    const says = conflictWord(file);
    // A picture shows which side was taken, and the list says how many places are left.
    if (says === null || says === "places" || says === "pickSide" || (file.image && file.settled)) return null;
    return <span className="shrink-0 text-label text-[color:var(--color-text-secondary)]">{t(`merge.${says}`)}</span>;
  };
  const headingPress = (file: GitConflict) => (
    <>
      {word(file)}
      {isDeletedOnce(file) ? (canSettle ? (["keep", "delete"] as const).map((choice) => press(file, choice)) : null) : takesASide(file) ? null : (
        <Button variant="outline" size="xs" data-focus="editor" onClick={() => onEditor(file.path)}>{t("files.openEditor")}</Button>
      )}
    </>
  );
  const asks = (file: GitConflict) => (
    <SettleAsks
      question={settling?.path === file.path ? settling : null}
      isActing={isActing}
      onSettle={() => settling && void settle(settling, true)}
      onCancel={onCancel}
    />
  );
  const body = (file: GitConflict, columns: number) => {
    if (!names) return null;
    const withheld = isWithheld(file) ? <PaneSentence>{t("files.secret")}</PaneSentence> : null;
    if (takesASide(file)) {
      return (
        <>
          {withheld}
          <SidePair vaultPath={vaultPath} file={file} titleOf={(side) => wordsOf(names[side]).title} pressOf={(side) => (canSettle ? press(file, side) : null)} />
        </>
      );
    }
    return withheld ?? (
      <>
        {canSettle && waitsForAnEditor(file) ? <HowToResolve /> : null}
        <ConflictBody file={file} held={lines.held.get(file.path)} ours={wordsOf(names.ours)} theirs={wordsOf(names.theirs)} columns={columns} onEditor={onEditor} onRenew={lines.renew} />
      </>
    );
  };
  const { askNear: askConflicts } = lines;
  const askNear = useCallback(
    (near: readonly PaneFile[]) => {
      askLines(near);
      askConflicts(near);
    },
    [askLines, askConflicts],
  );
  const { paneActs } = discards;
  return {
    isAsking: settling !== null,
    onCancel,
    askNear,
    /** For every file of the pane: one in conflict has these acts, any other those of Discard. */
    paneActs: {
      ...paneActs,
      asked: paneActs.asked ?? settling?.path ?? null,
      press: (file: PaneFile) => (file.conflict ? headingPress(file.conflict) : paneActs.press(file)),
      under: (file: PaneFile) => (
        <>
          {file.conflict ? asks(file.conflict) : null}
          {paneActs.under(file)}
        </>
      ),
      body: (file: PaneFile, columns: number) => (file.conflict ? body(file.conflict, columns) : null),
    },
  };
}
