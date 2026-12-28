import type { ListedRefs, ListedWorktree, LocalBranch, Stash } from "@/shared/contract/git-history";

import type { GitPlace } from "./git-place";

/** What the repository says of an opened place: where its commits begin, and what its head names. */
export type LookedAt =
  | { kind: "commits"; name: string; start: string | null; branch: LocalBranch | null; worktree: ListedWorktree | null; upstream: { name: string; hash: string } | null; /** The branch that holds every commit of this one. */ heldBy?: string | null }
  | { kind: "stash"; stash: Stash };

/** A worktree's folder by its own name. */
export const folderNameOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** The remote's branch that a name such as `origin/feat/x` means. A remote's own name may hold a slash. */
function remoteBranch(refs: ListedRefs, name: string) {
  for (const remote of refs.remotes) {
    const found = remote.branches.find((branch) => `${remote.name}/${branch.name}` === name);
    if (found) return found;
  }
  return null;
}

/** Where the branch it follows stands, which is a local branch at times. */
function upstreamOf(refs: ListedRefs, branch: LocalBranch): { name: string; hash: string } | null {
  if (branch.upstream?.kind !== "held") return null;
  const { name } = branch.upstream;
  const hash = (remoteBranch(refs, name) ?? refs.branches.find((each) => each.name === name))?.hash;
  return hash === undefined ? null : { name, hash };
}

/** Commits that no name holds, from `start` on. */
export const commitAlone = (name: string, start: string | null, worktree: ListedWorktree | null = null): LookedAt => ({ kind: "commits", name, start, branch: null, worktree, upstream: null });

/** `null` when the repository no longer names it, or does so past the names that are read. */
export function lookedAt(refs: ListedRefs, place: GitPlace): LookedAt | null {
  const ofBranch = (branch: LocalBranch, worktree: ListedWorktree | null): LookedAt => ({ kind: "commits", name: branch.name, start: branch.hash, branch, worktree, upstream: upstreamOf(refs, branch) });
  switch (place.kind) {
    case "branch": {
      const branch = refs.branches.find((each) => each.name === place.name);
      return branch ? ofBranch(branch, null) : null;
    }
    case "remote": {
      const branch = remoteBranch(refs, place.name);
      return branch ? commitAlone(place.name, branch.hash) : null;
    }
    case "tag": {
      const tag = refs.tags.find((each) => each.name === place.name);
      return tag ? commitAlone(tag.name, tag.hash) : null;
    }
    case "worktree": {
      const worktree = refs.worktrees.find((each) => each.path === place.path);
      if (!worktree) return null;
      const branch = refs.branches.find((each) => each.name === worktree.branch);
      return branch ? ofBranch(branch, worktree) : commitAlone(worktree.branch ?? worktree.hash?.slice(0, 7) ?? worktree.folderName, worktree.hash, worktree);
    }
    case "stash": {
      const stash = refs.stashes.find((each) => each.hash === place.hash);
      return stash ? { kind: "stash", stash } : null;
    }
    default:
      return null;
  }
}
