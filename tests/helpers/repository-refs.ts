import type { ListedRefs, LocalBranch, RefFork } from "@/shared/contract/git-history";

export const branchLike = (name: string, hash: string, more: Partial<LocalBranch> = {}): LocalBranch => ({ name, hash, subject: `work on ${name}`, committedAt: "2026-12-20T00:26:00.000Z", upstream: null, isCurrent: false, openIn: null, openInWorktreeId: null, ...more });

/** Three commits, two files, and one commit of `main` that is not here. */
export const forkLike = (more: Partial<RefFork> = {}): RefFork => ({ defaultBranch: "main", against: "main", hash: "e".repeat(40), commits: 3, behind: 1, changedFiles: 2, ...more });

/** What a repository names: `main`, checked out, unless a spec says otherwise. */
export function refsWith(more: Partial<ListedRefs> = {}): ListedRefs {
  const head = "f".repeat(40);
  return {
    head: { kind: "branch", name: "main", hash: head },
    branches: [branchLike("main", head, { isCurrent: true })],
    remotes: [],
    tags: [],
    stashes: [],
    worktrees: [],
    submodules: [],
    leftOut: { branches: 0, remotes: 0, tags: 0, stashes: 0, worktrees: 0, submodules: 0 },
    ...more,
  };
}
