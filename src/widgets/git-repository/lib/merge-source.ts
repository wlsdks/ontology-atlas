import type { MergeFrom } from "@/shared/contract/branch-acts";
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
