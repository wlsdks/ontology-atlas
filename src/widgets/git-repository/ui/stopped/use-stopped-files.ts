import { useMemo } from "react";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

import { fileOfConflict, fileOfRow, readOnly, type PaneFile } from "../../model/pane-file";
import { hasOwnGroup } from "../../model/conflicts";
import { goesIntoMerge, othersAtStop } from "../../model/others-at-stop";
import type { RepositoryRead } from "../../model/read-changes";

const NO_ROWS: readonly GitChangedRow[] = [];

/** The files a stopped act leaves to read: those in conflict, then the others while their groups are open. */
export function useStoppedFiles(vaultPath: string, shown: RepositoryRead | null, rowsByPath: ReadonlyMap<string, GitChangedRow>) {
  const stopped = shown?.stopped ?? null;
  const rows = shown?.rows ?? NO_ROWS;
  const [isRestOpen, setRestOpen] = useArrivalMemory(`${vaultPath}:git-merged-open`, false);
  /** Those the act changed without a conflict; where it left none, all that is changed. */
  const rest = useMemo(() => {
    if (!stopped) return NO_ROWS;
    return hasOwnGroup(stopped) ? stopped.cleanPaths.flatMap((path) => rowsByPath.get(path) ?? []) : rows;
  }, [stopped, rows, rowsByPath]);
  /** The person's own changes beside a merge. Their group stands open when one of them goes in, until it is pressed in this merge. */
  const own = useMemo(() => (shown ? othersAtStop(shown) : NO_ROWS), [shown]);
  const mergeNow = `${shown?.head} ${stopped?.from}`;
  const [pressed, setPressed] = useArrivalMemory<{ merge: string; isOpen: boolean } | null>(`${vaultPath}:git-others-open`, null);
  const isOwnOpen = pressed?.merge === mergeNow ? pressed.isOpen : own.some(goesIntoMerge);
  const files = useMemo((): PaneFile[] => {
    if (!stopped) return [];
    const others = isRestOpen || !hasOwnGroup(stopped) ? rest.map((row) => readOnly(fileOfRow(row))) : [];
    // Their rows stay with them, to say what each is; only nothing can be done to one here.
    const beside = isOwnOpen ? own.map((row) => fileOfRow({ ...row, canDiscard: false })) : [];
    return [...stopped.files.map((file) => fileOfConflict(file, rowsByPath.get(file.path))), ...others, ...beside];
  }, [stopped, rest, own, rowsByPath, isRestOpen, isOwnOpen]);
  return { rest, own, files, isRestOpen, setRestOpen, isOwnOpen, setOwnOpen: (isOpen: boolean) => setPressed({ merge: mergeNow, isOpen }) };
}
