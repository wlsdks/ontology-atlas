import type { ListedRefs, PastDefault, RefFork } from "@/shared/contract/git-history";
import { call } from "@/shared/lib/atlas-client/call";

/**
 * What the repository around the folder names, and where `HEAD` stands in it. `null` outside a
 * repository; throws the code of the reason when it could not be read.
 */
export async function repositoryRefs(vaultPath: string): Promise<ListedRefs | null> {
  const reply = await call("repository_refs", { vaultPath });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "read") return reply.value.refs;
  if (reply.value.why === "no-history") return null;
  throw new Error(reply.value.why);
}

/**
 * How many commits `hash` holds that the checked-out one does not. `null` where Git took too long to
 * count, and before the first commit; throws the code of the reason when it could not be read.
 */
export async function commitsNotInHead(vaultPath: string, hash: string): Promise<number | null> {
  const reply = await call("commits_not_in_head", { vaultPath, hash });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value.count;
}

/**
 * How many commits each local branch holds that the default branch does not, by the branch's name.
 * `null` where there is no default branch; throws the code of the reason when it could not be read.
 */
export async function commitsPastDefault(vaultPath: string): Promise<PastDefault | null> {
  const reply = await call("commits_past_default", { vaultPath });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value.past;
}

/**
 * Where `hash` left the default branch, and how far the two are apart since. `null` where there is no
 * default branch; throws the code of the reason when it could not be read.
 */
export async function forkOfRef(vaultPath: string, hash: string): Promise<RefFork | null> {
  const reply = await call("fork_of_ref", { vaultPath, hash });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value.fork;
}
