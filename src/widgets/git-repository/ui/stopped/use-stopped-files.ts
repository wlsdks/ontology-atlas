import { useMemo } from "react";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStopped } from "@/shared/lib/git/repository/merge";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

import { fileOfConflict, fileOfRow, readOnly, type PaneFile } from "../../model/pane-file";
import { hasOwnGroup } from "../../model/conflicts";

const NO_ROWS: readonly GitChangedRow[] = [];

/** The files a stopped act leaves to read: those in conflict, then the others while their group is open. */
export function useStoppedFiles(vaultPath: string, stopped: GitStopped | null, rows: readonly GitChangedRow[], rowsByPath: ReadonlyMap<string, GitChangedRow>) {
  const [isRestOpen, setRestOpen] = useArrivalMemory(`${vaultPath}:git-merged-open`, false);
  /** Those the act changed without a conflict; where it left none, all that is changed. */
  const rest = useMemo(() => {
    if (!stopped) return NO_ROWS;
    return hasOwnGroup(stopped) ? stopped.cleanPaths.flatMap((path) => rowsByPath.get(path) ?? []) : rows;
  }, [stopped, rows, rowsByPath]);
  const files = useMemo((): PaneFile[] => {
    if (!stopped) return [];
    const others = isRestOpen || !hasOwnGroup(stopped) ? rest.map((row) => readOnly(fileOfRow(row))) : [];
    return [...stopped.files.map((file) => fileOfConflict(file, rowsByPath.get(file.path))), ...others];
  }, [stopped, rest, rowsByPath, isRestOpen]);
  return { rest, files, isRestOpen, setRestOpen };
}
