import { useCallback, useEffect } from "react";

import type { ListedRefs } from "@/shared/contract/git-history";

import { branchTrees, readBranchTree } from "./branch-tree";

/**
 * The branches of the folder as they were read last, read again with each new `refs` and after each act while
 * `isAsked`. `isRefused` with no `read` leaves the plain list to stand in.
 */
export function useBranchTree(vaultPath: string, { isAsked, refs, acts }: { isAsked: boolean; refs: ListedRefs | null; acts: number }) {
  const [{ read, isRefused }] = branchTrees.use(vaultPath);
  useEffect(() => {
    if (isAsked) void readBranchTree(vaultPath);
  }, [vaultPath, isAsked, refs, acts]);
  const again = useCallback(() => void readBranchTree(vaultPath), [vaultPath]);
  return { read, isRefused, again };
}
