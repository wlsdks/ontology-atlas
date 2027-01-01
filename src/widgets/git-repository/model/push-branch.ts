import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import { gitPushOnly, type GitPushOnlyOutcome, type GitStatusResult } from "@/shared/lib/git/tauri-git";

import { folderMemory } from "./folder-memory";

/** A branch and its last commit. Another branch may stand on the same commit. */
type Head = Pick<GitStatusResult, "branch" | "headHash">;

/** The commit a remote refused last because it holds others this computer does not, and its branch. */
const refused = folderMemory<Head>("git-refused-push", { branch: null });

/** When a push from here last arrived: what GitHub runs for it starts soon after. */
export const lastPush = folderMemory<{ atMs: number | null }>("git-last-push", { atMs: null });

/** Pushes `head` of `branch`, from the bar or with a commit: both remember a refusal that a pull answers. */
export async function pushBranch(vaultPath: string, { branch, head, upstream, isFirst }: { branch: string; head: string; upstream: string | null; isFirst: boolean }): Promise<GitPushOnlyOutcome | null> {
  const answer = await gitPushOnly(vaultPath, branch, head, upstream, isFirst);
  if (answer?.pushed) {
    forgetRefusedPush(vaultPath);
    lastPush.change(vaultPath, { atMs: Date.now() });
  }
  else if (answer && parseNativeError(answer.message).code === "push-non-fast-forward") refused.change(vaultPath, { branch, headHash: head });
  return answer;
}

/** A fetch, a pull's too, brought what the remote holds: from then on the counts say whether to pull. */
export function forgetRefusedPush(vaultPath: string): void {
  refused.change(vaultPath, { branch: null });
}

/** The push of the commit on show was refused for that, and nothing was fetched or sent since. */
export function useIsRemoteAhead(vaultPath: string | null, now: (Head & Pick<GitStatusResult, "ahead">) | null): boolean {
  const [{ branch, headHash }] = refused.use(vaultPath ?? "");
  return branch !== null && now?.branch === branch && now.headHash === headHash && now.ahead !== 0;
}
