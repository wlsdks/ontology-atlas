import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

import type { RepositoryRead } from "./read-changes";

type Read = Pick<RepositoryRead, "rows" | "total" | "stopped">;

const NONE: readonly GitChangedRow[] = [];

/** Whether the page was given every file it needs to tell the merge's own from the others. */
const isTold = ({ rows, total, stopped }: Read) => stopped !== null && stopped.clean <= stopped.cleanPaths.length && total <= rows.length;

/** The changed files that a stopped merge neither brought nor has in conflict: the person's own. */
export function othersAtStop(read: Read): readonly GitChangedRow[] {
  const { stopped, rows } = read;
  if (stopped?.operation !== "merge" || !isTold(read)) return NONE;
  const ofTheMerge = new Set([...stopped.files.map((file) => file.path), ...stopped.cleanPaths]);
  return rows.filter((row) => !ofTheMerge.has(row.path));
}

/** *Finish merge* commits the whole index, so a file staged beside the merge goes in with it. */
export const goesIntoMerge = (row: GitChangedRow): boolean => row.staged !== "none";

/** Those of them that *Finish merge* takes along; `null` where they cannot be told from what the merge brought. */
export function takenAlong(read: Read): readonly string[] | null {
  // Where Atlas cannot offer the abort, Git gave no result of the merge, and all that is staged counts as brought.
  if (!isTold(read) || read.stopped?.abort !== "offered") return null;
  return othersAtStop(read).filter(goesIntoMerge).map((row) => row.path);
}
