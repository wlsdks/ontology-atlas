import type { GitPastCommit } from "@/shared/lib/git/repository/history";

/** What of a merge's own commits is read so far. */
export interface MergedCommits {
  commits: readonly GitPastCommit[];
  more: boolean;
}

export type LandedRow =
  /** On the branch itself. `isOpen` for a merge whose commits stand under it. */
  | { kind: "landed"; commit: GitPastCommit; isOpen: boolean }
  /** Brought by the merge above it. */
  | { kind: "merged"; commit: GitPastCommit; merge: string; isFirst: boolean; isLast: boolean }
  /** The rest of what a merge brought waits for a press; `count` is `null` while the first are read. */
  | { kind: "rest"; merge: string; count: number | null };

/** The rows of the history in order: each commit of the branch, and under an opened merge what it brought. */
export function landedRows(commits: readonly GitPastCommit[], opened: ReadonlySet<string>, merged: ReadonlyMap<string, MergedCommits>): LandedRow[] {
  return commits.flatMap((commit): LandedRow[] => {
    const isOpen = canOpen(commit) && opened.has(commit.hash);
    const landed: LandedRow = { kind: "landed", commit, isOpen };
    if (!isOpen) return [landed];
    const read = merged.get(commit.hash);
    if (!read) return [landed, { kind: "rest", merge: commit.hash, count: null }];
    const brought = read.commits.map((each, index): LandedRow => ({ kind: "merged", commit: each, merge: commit.hash, isFirst: index === 0, isLast: !read.more && index === read.commits.length - 1 }));
    const left = (commit.brought ?? 0) - read.commits.length;
    return [landed, ...brought, ...(read.more ? [{ kind: "rest", merge: commit.hash, count: Math.max(1, left) } as const] : [])];
  });
}

/** What a search found, each change once: the one commit of a merge that was found too is the same change. */
export function eachChangeOnce(found: readonly GitPastCommit[]): readonly GitPastCommit[] {
  const named = new Set(found.map((commit) => commit.hash));
  return found.filter(({ broughtBy }) => broughtBy === null || broughtBy.brought > 1 || !named.has(broughtBy.hash));
}

/** Whether the commit is a merge with commits of its own to show. One alone is the same change under another hash. */
export const canOpen = (commit: GitPastCommit): boolean => (commit.brought ?? 0) > 1;

/** A row's name across reads. */
export const keyOfRow = (row: LandedRow): string => (row.kind === "rest" ? `rest of ${row.merge}` : row.commit.hash);
