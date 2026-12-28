import type { Below, DrawnTree, GitPastCommit } from "@/shared/contract/git-history";
import { call } from "@/shared/lib/atlas-client/call";

/** The repository's branches beside two lines; `null` before its first commit. Throws the code of the reason when they could not be read. */
export async function branchTree(vaultPath: string): Promise<DrawnTree | null> {
  const reply = await call("branch_tree", { vaultPath });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "read") return reply.value.tree;
  if (reply.value.why === "no-history") return null;
  throw new Error(reply.value.why);
}

export interface LinePage {
  commits: GitPastCommit[];
  below: Below;
}

/**
 * The next rows, 200 at most, of the line whose newest commit is `hash`; `null` where the tree has moved
 * since, which is asked for first then.
 */
export async function branchLine(vaultPath: string, hash: string, skip: number, take: number): Promise<LinePage | null> {
  const reply = await call("branch_line", { vaultPath, hash, skip, take });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value.kind === "moved" ? null : { commits: reply.value.commits, below: reply.value.below };
}
