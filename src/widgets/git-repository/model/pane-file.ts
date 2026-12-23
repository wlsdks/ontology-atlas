import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitCommitPath } from "@/shared/lib/git/repository/history";
import type { GitConflict } from "@/shared/lib/git/repository/merge";

import { isEditedText } from "./conflicts";

/** One file of the pane: an uncommitted one, with its row, or one a commit changed. */
export interface PaneFile {
  path: string;
  oldPath: string | null;
  change: GitChangedRow["change"];
  /** The state the list shows; `null` for a past commit, which does not change. */
  stamp: string | null;
  added: number | null;
  removed: number | null;
  /** Starts folded: the pane says how many lines changed and shows them on a press. */
  folded: boolean;
  /** Atlas reads its lines. Never for a secret name, nor where the row already says all there is. */
  hasLines: boolean;
  isSecret: boolean;
  row: GitChangedRow | null;
  /** It was in conflict when Git stopped. While it has no lines of its own its two sides stand there. */
  conflict?: GitConflict;
  /** The list no longer has it: what became of it stands in its place. */
  isGone?: boolean;
}

export function goneFile(path: string): PaneFile {
  return { path, oldPath: null, change: "modified", stamp: null, added: null, removed: null, folded: false, hasLines: false, isSecret: false, row: null, isGone: true };
}

/** `row` is what the list of changed files says of it; none does of a file that is again as the last commit has it. */
export function fileOfConflict(conflict: GitConflict, row: GitChangedRow | undefined): PaneFile {
  if (row && isEditedText(conflict)) return { ...readOnly(fileOfRow(row)), conflict };
  return { path: conflict.path, oldPath: null, change: "conflict", stamp: conflict.stamp, added: null, removed: null, folded: false, hasLines: false, isSecret: false, row: null, conflict };
}

/** A file that cannot be chosen now is read as one of a commit is: with its lines, without a tick or a press. */
export const readOnly = (file: PaneFile): PaneFile => ({ ...file, row: null });

/** Its tick takes every line, where a person may want only some. */
export const hasLinesToChoose = (row: GitChangedRow): boolean => row.kind === "text" && row.change === "modified";

/** The changed lines of a commit's file that start folded, as Rust folds an uncommitted one. */
const FOLDS_OVER = 1_000;

export function fileOfRow(row: GitChangedRow): PaneFile {
  const isSecret = row.leftOut === "secret";
  const isListedOnly = row.noTick !== null && row.noTick !== "conflict";
  return {
    path: row.path,
    oldPath: row.oldPath,
    change: row.change,
    stamp: row.stamp,
    added: row.added,
    removed: row.removed,
    folded: row.folded,
    hasLines: row.kind === "text" && !isSecret && !isListedOnly && row.leftOut !== "tooLarge",
    isSecret,
    row,
  };
}

export function fileOfCommit(file: GitCommitPath): PaneFile {
  return {
    path: file.path,
    oldPath: file.oldPath,
    change: file.change,
    stamp: null,
    added: file.added,
    removed: file.removed,
    folded: (file.added ?? 0) + (file.removed ?? 0) > FOLDS_OVER,
    hasLines: !file.secret,
    isSecret: file.secret,
    row: null,
  };
}
