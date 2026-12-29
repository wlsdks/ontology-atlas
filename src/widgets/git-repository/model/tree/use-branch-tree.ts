import { useCallback, useEffect } from "react";

import type { ListedRefs } from "@/shared/contract/git-history";

import { branchTrees, readBranchTree } from "./branch-tree";

/**
 * The branches of the folder as they were read last, read again with each new `refs` and after each act, wherever
 * the person is: the sidebar draws its marks from them. `isRefused` with no `read` leaves the plain list to stand in.
 */
export function useBranchTree(vaultPath: string, { refs, acts }: { refs: ListedRefs | null; acts: number }) {
  const [{ read, isRefused }] = branchTrees.use(vaultPath);
  useEffect(() => {
    void readBranchTree(vaultPath);
  }, [vaultPath, refs, acts]);
  const again = useCallback(() => void readBranchTree(vaultPath), [vaultPath]);
  return { read, isRefused, again };
}
