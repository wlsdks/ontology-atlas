/** What a look at the two branches came to. */
export type MergeAnswer =
  | { kind: "looking" }
  | { kind: "clean" }
  /** Without conflicts so far, but a merge program of the person's own settings merges `files`. */
  | { kind: "undecided"; files: readonly string[]; unlisted: number }
  /** Merging stops at them. `unlisted`: how many more there are; `undecided`: how many a program of their own settings merges. */
  | { kind: "clash"; files: readonly string[]; unlisted: number; undecided: number }
  /** Something stands against it, which `says` tells; `files` are uncommitted, and the merge would write over them. `needsName`: Git knows none for the commit. `putsAside`: the press merges nothing yet, and puts edits of an earlier act on the list of stashes. */
  | { kind: "blocked"; files: readonly string[]; says: string; needsName?: boolean; putsAside?: boolean; canLookAgain?: boolean }
  /** Nobody could tell what it would do, so it cannot be started here. */
  | { kind: "unknown"; says: string; canLookAgain: boolean };

/** Asked before a branch is merged into the checked-out one. */
export interface MergeAsked {
  /** The branch that comes in. */
  theirs: string;
  /** The checked-out one. */
  mine: string;
  /** Their branch left from mine; `null` while that is not known. The same through every answer about one branch. */
  isTheirsFromMine: boolean | null;
  /** What it brings, merges counted among the commits; `null` while, or where, it is not counted. */
  brings: { commits: number; files: number | null } | null;
  /** Uncommitted files, which stay as they are. */
  uncommitted: number;
  answer: MergeAnswer;
  /** The press was made and Git is at work. */
  isMerging?: boolean;
}
