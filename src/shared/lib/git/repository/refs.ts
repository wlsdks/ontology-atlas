import type { LandedTips, ListedRefs, PastDefault, RefFork } from "@/shared/contract/git-history";
import { call } from "@/shared/lib/atlas-client/call";
import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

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

/** The same for a folder the person connected as code. `null` where it is in no repository, or could not be read. */
export async function codeFolderRefs(repositoryPath: string): Promise<ListedRefs | null> {
  const reply = await call("code_folder_refs", { repositoryPath });
  return reply.kind === "ok" && reply.value.kind === "read" ? reply.value.refs : null;
}

/** Fetches from `origin` for such a folder, on a press alone; false where nothing came. */
export async function fetchCodeFolder(repositoryPath: string): Promise<boolean> {
  try {
    return (await nativeInvoke()?.<boolean>("git_fetch_code_folder", { repositoryPath })) === true;
  } catch {
    return false;
  }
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
 * Which of `tips` the default branch has the changes of as one commit of its own; at most 16 at once. `null` where
 * there is no default branch; throws the code of the reason when it could not be read.
 */
export async function branchesLanded(vaultPath: string, tips: string[]): Promise<LandedTips | null> {
  const reply = await call("branches_landed", { vaultPath, tips });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value.landed;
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
