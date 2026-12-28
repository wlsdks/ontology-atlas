import { useMemo } from "react";
import { useTranslations } from "use-intl";

import type { GitNoTick } from "@/shared/lib/git/repository/changes";
import { cn } from "@/shared/lib/cn";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { ChangedLines } from "@/shared/ui/changed-lines/changed-lines";

import { isAwaited, isFolded, type LinesState } from "../../model/file-lines";
import type { PaneFile } from "../../model/pane-file";
import { PaneSentence } from "./PaneSentence";

/** The most lines a press shows; the rest is read in an editor. */
const MOST_LINES = 3_000;

const NO_TICK_BODY: Record<GitNoTick, "ownRepositoryBody" | "removedKept" | "filter" | "gitRefuses" | null> = {
  conflict: null,
  ownRepository: "ownRepositoryBody",
  removedKept: "removedKept",
  filter: "filter",
  letterCase: "gitRefuses",
  sparse: "gitRefuses",
  lineEnds: "gitRefuses",
};

/** What stands under a file's heading: its changed lines, or why there are none. */
export function FileBody({ file, state, stale, ticked, columns, onOpen, onRenew, onEditor }: {
  file: PaneFile;
  state: LinesState;
  stale: boolean;
  ticked: boolean;
  columns: number;
  onOpen: (path: string) => void;
  onRenew: (path: string) => void;
  onEditor: (path: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const answer = state.held.get(file.path)?.answer;
  const isWaiting = useDelayedVisible(isAwaited(file, state));
  const labels = useMemo(() => ({ added: t("docReaderAddedLine"), removed: t("docReaderRemovedLine") }), [t]);
  const again = { label: t("files.again"), run: () => onRenew(file.path) };

  if (file.isSecret) {
    return (
      <>
        <PaneSentence>{t("files.secret")}</PaneSentence>
        {ticked ? <PaneSentence warns>{t("files.secretTicked")}</PaneSentence> : null}
      </>
    );
  }
  const refused = file.row?.noTick ? NO_TICK_BODY[file.row.noTick] : null;
  if (refused) return <PaneSentence>{t(`files.${refused}`)}</PaneSentence>;
  if (file.row?.submodule?.changedInside) return <PaneSentence>{t("files.submoduleInside")}</PaneSentence>;
  if (!file.hasLines) return null;

  if (isFolded(file, state)) {
    const total = answer?.changed ?? (file.added ?? 0) + (file.removed ?? 0);
    const label = total > MOST_LINES ? t("files.showFirst", { shown: MOST_LINES, total }) : t("files.showLines", { count: total });
    return <PaneSentence press={{ label, run: () => onOpen(file.path) }} />;
  }
  if (!answer) return isWaiting ? <PaneSentence>{t("historyMoreBusy")}</PaneSentence> : null;
  if (answer.content.form === "none") {
    if (answer.content.why === "secret") return <PaneSentence>{t("files.secret")}</PaneSentence>;
    if (answer.content.why === "permissions") return <PaneSentence>{t("files.permissions")}</PaneSentence>;
    // Of one read in an earlier state the heading has the press.
    if (answer.content.why === "unreadable") return <PaneSentence press={stale ? null : again}>{t("files.unreadable")}</PaneSentence>;
    // An uncommitted file's row says what it is; a commit's list does not know.
    return file.row ? null : <PaneSentence>{t("files.noLines")}</PaneSentence>;
  }
  const { lines } = answer.content;
  return (
    <>
      {lines.length === 0 ? (
        file.oldPath !== null ? <PaneSentence>{t("files.onlyRenamed", { path: file.oldPath })}</PaneSentence> : null
      ) : (
        <div className={cn("pl-(--git-code-inset)", stale && "opacity-(--opacity-stale)")}>
          <ChangedLines
            lines={lines}
            path={file.path}
            columns={columns}
            measured={/\.(md|mdx|markdown)$/i.test(file.path)}
            labels={labels}
          />
        </div>
      )}
      {answer.changed !== null && answer.shown < answer.changed ? (
        <div className="pt-4">
          <PaneSentence isUnderName={false} press={file.row ? { label: t("files.openEditor"), run: () => onEditor(file.path) } : null}>
            {t("files.capped", { shown: answer.shown, total: answer.changed })}
          </PaneSentence>
        </div>
      ) : null}
    </>
  );
}
