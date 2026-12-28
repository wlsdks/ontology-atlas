import type { AgentHere as Session } from "@/shared/lib/git/use-agents-here";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import { AgentHere } from "./AgentHere";
import { BranchName } from "./BranchName";

/**
 * What stands beside the title: the branch, then the agent sessions seen in this folder. The answer
 * is held above both, so the name makes room in the commit that brings the line.
 */
export function BranchLine({ status, sessions }: { status: GitStatusResult; sessions: readonly Session[] }) {
  return (
    <>
      <BranchName status={status} />
      <AgentHere sessions={sessions} />
    </>
  );
}
