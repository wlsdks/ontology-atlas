import type { GitSideCommit, GitStopped } from "@/shared/lib/git/repository/merge";

const named = ({ hash, subject }: GitSideCommit) => `${hash} (${subject})`;

/** Whose text a side is: which words stand over it, and the names beside them. */
export interface SideName {
  says: { key: "merge.sideOurs" | "merge.sideTheirs" | "stopped.sideHere" | "stopped.sideApplied" } | { key: "stopped.undoing"; commit: string };
  name: string | null;
  /** Commits a rebase has moved onto it: from the second stop on this side can be the person's own work. */
  already: number;
}

export function sideNames(stopped: GitStopped, branch: string | null): { ours: SideName; theirs: SideName } {
  const { sides, from, operation } = stopped;
  if (operation === "merge") {
    return { ours: { says: { key: "merge.sideOurs" }, name: branch, already: 0 }, theirs: { says: { key: "merge.sideTheirs" }, name: from, already: 0 } };
  }
  const here = sides?.here;
  const applied = sides?.applied;
  const commit = applied?.commit ?? null;
  const ours: SideName = { says: { key: "stopped.sideHere" }, name: here ? (here.name ?? (here.commit && named(here.commit))) : branch, already: here?.already ?? 0 };
  if (applied?.undone && commit) return { ours, theirs: { says: { key: "stopped.undoing", commit: commit.hash }, name: commit.subject, already: 0 } };
  const parts = [applied?.name ?? null, commit && named(commit)].filter((part) => part !== null);
  return { ours, theirs: { says: { key: "stopped.sideApplied" }, name: parts.length > 0 ? parts.join(", ") : from, already: 0 } };
}
