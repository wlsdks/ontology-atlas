import type { ComponentProps } from "react";

import type { AgentHere as Session } from "@/shared/lib/git/use-agents-here";

import { AgentHere } from "./AgentHere";
import { BranchName } from "./BranchName";

/**
 * What stands beside the title: the branch, then the agent sessions seen in this folder. The answer
 * is held above both, so the name makes room in the commit that brings the line.
 */
export function BranchLine({ sessions, ...branch }: ComponentProps<typeof BranchName> & { sessions: readonly Session[] }) {
  return (
    <>
      <BranchName {...branch} />
      <AgentHere sessions={sessions} />
    </>
  );
}
