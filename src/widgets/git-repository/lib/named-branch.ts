import type { MergeFrom, SwitchTo } from "@/shared/contract/branch-acts";
import type { ListedRefs } from "@/shared/contract/git-history";

/** A branch as Rust merges it, by the name a row shows; `null` for the checked-out one and for no branch. */
export function mergeSourceOf(refs: ListedRefs, name: string): { name: string; from: MergeFrom } | null {
  const own = refs.branches.find((branch) => branch.name === name);
  if (own) return own.isCurrent ? null : { name, from: { kind: "local", branch: name } };
  for (const remote of refs.remotes) {
    const found = remote.branches.find((branch) => `${remote.name}/${branch.name}` === name);
    if (found) return { name, from: { kind: "remote", remote: remote.name, branch: found.name } };
  }
  return null;
}

/** Where Switch goes for such a branch: one of a remote that stands here at the same commit is that one; `null` where another worktree has it open. */
export function switchToOf(refs: ListedRefs, { from }: { from: MergeFrom }): SwitchTo | null {
  if (from.kind === "local") return refs.branches.find((branch) => branch.name === from.branch)?.openIn ? null : from;
  const found = refs.remotes.find(({ name }) => name === from.remote)?.branches.find((branch) => branch.name === from.branch);
  const own = refs.branches.find((branch) => branch.name === from.branch && branch.hash === found?.hash);
  if (own === undefined) return from;
  return own.isCurrent || own.openIn ? null : { kind: "local", branch: own.name };
}
