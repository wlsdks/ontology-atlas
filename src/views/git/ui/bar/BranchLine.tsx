import type { ComponentProps } from "react";

import type { AgentHere as Session } from "@/shared/lib/git/use-agents-here";

import { AgentHere } from "./AgentHere";
import { BranchName } from "./BranchName";

/**
 * What stands beside the title: the branch, where the sidebar's band does not say it, then the agent sessions
 * seen in this folder. The answer is held above both, so the name makes room in the commit that brings the line.
 */
export function BranchLine({ sessions, hasName, ...branch }: ComponentProps<typeof BranchName> & { sessions: readonly Session[]; hasName: boolean }) {
  return (
    <>
      {hasName ? <BranchName {...branch} /> : null}
      <AgentHere sessions={sessions} />
    </>
  );
}
