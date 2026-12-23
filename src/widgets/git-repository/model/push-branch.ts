import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import { gitPushOnly, type GitPushOnlyOutcome, type GitStatusResult } from "@/shared/lib/git/tauri-git";

import { folderMemory } from "./folder-memory";

/** The branch on show and its last commit. Another branch may stand on the same commit. */
type ShownHead = Pick<GitStatusResult, "branch" | "headHash">;

/** The commit a remote refused last because it holds others this computer does not, and its branch. */
const refused = folderMemory<ShownHead>("git-refused-push", { branch: null });

/** Pushes `head` of `branch`, from the bar or with a commit: both remember a refusal that a pull answers. */
export async function pushBranch(vaultPath: string, { branch, head, upstream, isFirst }: { branch: string; head: string; upstream: string | null; isFirst: boolean }): Promise<GitPushOnlyOutcome | null> {
  const answer = await gitPushOnly(vaultPath, branch, head, upstream, isFirst);
  if (answer?.pushed) refused.change(vaultPath, { branch: null });
  else if (answer && parseNativeError(answer.message).code === "push-non-fast-forward") refused.change(vaultPath, { branch, headHash: head });
  return answer;
}

/** The push of the commit on show was refused for that. A pull puts another on top, and then there is something to push. */
export function useIsRemoteAhead(vaultPath: string | null, now: ShownHead | null): boolean {
  const [{ branch, headHash }] = refused.use(vaultPath ?? "");
  return branch !== null && now?.branch === branch && now.headHash === headHash;
}
