import { useEffect, useMemo, useState } from "react";

import { gitSummaryFreshness, type GitSummaryVerdict } from "@/shared/lib/git/tauri-git";

export interface SummaryCandidate {
  slug: string;
  kind: string;
}

export interface SummaryFreshnessResult {
  verdicts: Map<string, GitSummaryVerdict>;
  unavailable: Set<string>;
}

/** The kinds whose body summarises their members; Rust filters again, so a wrong list asks less. */
const SUMMARY_KINDS: readonly string[] = ["project", "domain"];
/** Bounds one request, not the work: Rust reads at most this many notes' histories. */
const MAX_SUMMARY_SLUGS = 64;

function emptyResult(): SummaryFreshnessResult {
  return { verdicts: new Map(), unavailable: new Set() };
}

/** One call judges every named summary; a call that fails leaves each asked slug unjudged. */
export async function readSummaryFreshness(
  vaultPath: string,
  slugs: readonly string[],
): Promise<SummaryFreshnessResult> {
  const asked = slugs.slice(0, MAX_SUMMARY_SLUGS);
  try {
    const answer = await gitSummaryFreshness(vaultPath, asked);
    if (!answer?.checked) return emptyResult();
    return {
      verdicts: new Map(answer.verdicts.map((verdict) => [verdict.slug, verdict])),
      unavailable: new Set(answer.unavailable),
    };
  } catch {
    return { verdicts: new Map(), unavailable: new Set(asked) };
  }
}

/** Committed-history verdicts refresh on folder/slug changes, not on uncommitted edits. */
export function useSummaryFreshness(
  vaultRootPath: string | undefined,
  nodes: readonly SummaryCandidate[],
): SummaryFreshnessResult {
  const [fetched, setFetched] = useState<{ key: string; result: SummaryFreshnessResult } | null>(null);
  const summarySlugsKey = useMemo(() => nodes
    .filter((node) => SUMMARY_KINDS.includes(node.kind))
    .map((node) => node.slug).sort().join("\n"), [nodes]);
  const requestKey = vaultRootPath && summarySlugsKey ? `${vaultRootPath}\u0000${summarySlugsKey}` : null;

  useEffect(() => {
    if (!requestKey || !vaultRootPath) return;
    let cancelled = false;
    void readSummaryFreshness(vaultRootPath, summarySlugsKey.split("\n"))
      .then((result) => {
        if (!cancelled) setFetched({ key: requestKey, result });
      });
    return () => { cancelled = true; };
  }, [requestKey, vaultRootPath, summarySlugsKey]);

  const empty = useMemo(() => emptyResult(), []);
  return fetched && fetched.key === requestKey ? fetched.result : empty;
}
