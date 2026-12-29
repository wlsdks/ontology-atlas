import { useMemo } from "react";

import type { AgentState } from "../../lib/agents-on-branches";
import { branchInks, liveBranches, type LaneInk } from "../../lib/tree/inks";
import { branchTrees } from "./branch-tree";

const NO_INKS: ReadonlyMap<string, LaneInk> = new Map();

/** What each branch of the folder is drawn in, by its name; empty until the tree is read. */
export function useBranchInks(vaultPath: string, agents: ReadonlyMap<string, AgentState>): ReadonlyMap<string, LaneInk> {
  const [{ read, hues }] = branchTrees.use(vaultPath);
  return useMemo(() => (read === null ? NO_INKS : branchInks(read.tree, hues, liveBranches(read, agents))), [read, hues, agents]);
}
