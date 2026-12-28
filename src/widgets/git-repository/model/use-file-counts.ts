import { useEffect, useRef, useState } from "react";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { changedFileCounts, type GitPastCommit } from "@/shared/lib/git/repository/history";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

const NONE: ReadonlyMap<string, number> = new Map();
/** Rust's own limit for one ask. */
const MOST_AT_ONCE = 200;

/**
 * How many files each of `commits` changed, by its hash. It takes Git longer than the commits themselves,
 * so it is read after them, once each: a commit never changes. One not counted yet, or never, is not in the map.
 * Those of an ask that failed are asked again on a return to the screen, so they never hold up the rest.
 */
export function useFileCounts(vaultPath: string, commits: readonly GitPastCommit[] | null): ReadonlyMap<string, number> {
  const [counts, setCounts] = useArrivalMemory<ReadonlyMap<string, number>>(`${vaultPath}:git-file-counts`, NONE);
  const asked = useRef(new Set<string>());
  /** Raised by each answer, so what one ask had no room for is asked next. */
  const [answers, setAnswers] = useState(0);
  const known = useRef(counts);
  useEffect(() => {
    const missing = (commits ?? []).map((commit) => commit.hash).filter((hash) => !known.current.has(hash) && !asked.current.has(hash));
    const next = missing.slice(0, MOST_AT_ONCE);
    if (next.length === 0) return;
    for (const hash of next) asked.current.add(hash);
    changedFileCounts(vaultPath, next).then(
      (answer) => {
        known.current = new Map([...known.current, ...Object.entries(answer).flatMap(([hash, count]): [string, number][] => (count === undefined ? [] : [[hash, count]]))]);
        setCounts(known.current);
      },
      (error: unknown) => reportWebviewError("unhandledrejection", error),
    ).then(() => setAnswers((before) => before + 1));
  }, [vaultPath, commits, answers, setCounts]);
  return counts;
}
