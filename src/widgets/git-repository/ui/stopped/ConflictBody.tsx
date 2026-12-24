import { Fragment, useMemo } from "react";
import { useTranslations } from "use-intl";

import type { GitConflict, GitConflictLines } from "@/shared/lib/git/repository/merge";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { ChangedLines, type ChangedLine } from "@/shared/ui/changed-lines/changed-lines";

import { hasGap, showsText } from "../../model/conflicts";
import type { HeldConflict } from "../../model/use-conflict-lines";
import { PaneSentence } from "../pane/PaneSentence";
import { SideLines } from "./SideLines";

type SideWords = { title: string; name: string | null };

const GAP: ChangedLine[] = [{ kind: "gap", old: null, new: null, pieces: [] }];

/** The text of a file in conflict: both sides of every place with the lines around them, or the file as it stands. */
export function ConflictBody({ file, held, ours, theirs, columns, onEditor, onRenew }: {
  file: GitConflict;
  held: HeldConflict | undefined;
  ours: SideWords;
  theirs: SideWords;
  columns: number;
  onEditor: (path: string) => void;
  onRenew: (path: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const isWaiting = useDelayedVisible(showsText(file) && held === undefined);
  if (!showsText(file)) return null;
  if (!held) return isWaiting ? <PaneSentence>{t("historyMoreBusy")}</PaneSentence> : null;
  const { answer } = held;
  if (!answer || (answer.form === "none" && answer.why === "unreadable")) {
    return <PaneSentence press={{ label: t("files.again"), run: () => onRenew(file.path) }}>{t("files.unreadable")}</PaneSentence>;
  }
  if (answer.form === "none") return <PaneSentence>{t(answer.why === "secret" ? "files.secret" : "files.noLines")}</PaneSentence>;
  return (
    <>
      {answer.form === "sides" ? <Places places={answer.places} ours={ours} theirs={theirs} columns={columns} /> : <Plain from={1} lines={answer.lines} columns={columns} />}
      {answer.shown < answer.total ? (
        <div className="pt-4">
          <PaneSentence isUnderName={false} press={{ label: t("files.openEditor"), run: () => onEditor(file.path) }}>
            {t("files.capped", { shown: answer.shown, total: answer.total })}
          </PaneSentence>
        </div>
      ) : null}
    </>
  );
}

function Places({ places, ours, theirs, columns }: {
  places: Extract<GitConflictLines, { form: "sides" }>["places"];
  ours: SideWords;
  theirs: SideWords;
  columns: number;
}) {
  return places.map((place, index) => {
    const last = places[index - 1];
    return (
      <Fragment key={place.line}>
        {last && hasGap(last, place) ? <ChangedLines lines={GAP} labels={NO_LABELS} columns={columns} /> : null}
        <Plain from={place.line - place.before.length} lines={place.before} columns={columns} />
        <div className="flex flex-col gap-2 py-1">
          <SideLines title={ours.title} name={ours.name} from={place.line + 1} lines={place.ours} />
          <SideLines title={theirs.title} name={theirs.name} from={place.theirsLine} lines={place.theirs} />
        </div>
        <Plain from={place.afterLine} lines={place.after} columns={columns} />
      </Fragment>
    );
  });
}

const NO_LABELS = { added: "", removed: "" };

/** Lines as they are in the file, with their numbers. */
function Plain({ from, lines, columns }: { from: number; lines: readonly string[]; columns: number }) {
  const drawn = useMemo(
    () => lines.map((text, index): ChangedLine => ({ kind: "same", old: from + index, new: from + index, pieces: [{ text, marked: false }] })),
    [from, lines],
  );
  return drawn.length > 0 ? <ChangedLines lines={drawn} labels={NO_LABELS} columns={columns} /> : null;
}
