/** What a look at the two branches came to. */
export type MergeAnswer =
  | { kind: "looking" }
  | { kind: "clean" }
  /** Merging stops at them. */
  | { kind: "clash"; files: readonly string[] }
  /** Uncommitted, and the merge would write over them. */
  | { kind: "blocked"; files: readonly string[] }
  /** Nobody could tell whether anything conflicts. */
  | { kind: "unknown" };

/** Asked before a branch is merged into the checked-out one. */
export interface MergeAsked {
  /** The branch that comes in. */
  theirs: string;
  /** The checked-out one. */
  mine: string;
  /** Their branch left from mine; `null` while that is not known. The same through every answer about one branch. */
  isTheirsFromMine: boolean | null;
  /** What it brings, merges counted among the commits; `null` while, or where, it is not counted. */
  brings: { commits: number; files: number } | null;
  /** Uncommitted files, which stay as they are. */
  uncommitted: number;
  answer: MergeAnswer;
}
