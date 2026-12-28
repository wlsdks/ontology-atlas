import { useCallback, useEffect, useRef, useState } from "react";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { mergedCommits } from "@/shared/lib/git/repository/history";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

import type { MergedCommits } from "../lib/landed-rows";

const NONE_OPEN: ReadonlySet<string> = new Set();
const NONE_READ: ReadonlyMap<string, MergedCommits> = new Map();

/**
 * The merges a person opened in the history, and what each brought, 200 commits at a time. A merge never
 * changes, so what was read is kept for a return to the screen.
 */
export function useMergedCommits(vaultPath: string) {
  const [opened, setOpened] = useArrivalMemory<ReadonlySet<string>>(`${vaultPath}:git-opened-merges`, NONE_OPEN);
  const [merged, setMerged] = useArrivalMemory<ReadonlyMap<string, MergedCommits>>(`${vaultPath}:git-merged-commits`, NONE_READ);
  const [failed, setFailed] = useState<string | null>(null);
  const known = useRef(merged);
  useEffect(() => {
    known.current = merged;
  }, [merged]);
  const asked = useRef(new Set<string>());

  const readMore = useCallback(
    (merge: string) => {
      if (asked.current.has(merge)) return;
      asked.current.add(merge);
      const before = known.current.get(merge)?.commits ?? [];
      mergedCommits(vaultPath, merge, before.length)
        .then(
          (page) => {
            setFailed(null);
            const next = new Map(known.current).set(merge, { commits: [...before, ...page.commits], more: page.more });
            known.current = next;
            setMerged(next);
          },
          (error: unknown) => {
            reportWebviewError("unhandledrejection", error);
            setFailed(merge);
          },
        )
        .finally(() => asked.current.delete(merge));
    },
    [vaultPath, setMerged],
  );
  const toggle = useCallback(
    (merge: string, isOpen: boolean) => {
      const next = new Set(opened);
      if (isOpen) next.add(merge);
      else next.delete(merge);
      setOpened(next);
      if (isOpen && !known.current.has(merge)) readMore(merge);
    },
    [opened, setOpened, readMore],
  );
  return { opened, merged, failed, toggle, readMore };
}
