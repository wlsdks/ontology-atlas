import { useEffect, useMemo, useState } from "react";

import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import { gitSummaryFreshness, type GitSummaryVerdict } from "@/shared/lib/git/tauri-git";

export interface SummaryCandidate {
  slug: string;
  kind: string;
}

export interface SummaryFreshnessResult {
  verdicts: Map<string, GitSummaryVerdict>;
  unavailable: Set<string>;
  cutShort: Set<string>;
}

/** The kinds whose body summarises their members; Rust filters again, so a wrong list asks less. */
const SUMMARY_KINDS: readonly string[] = ["project", "domain"];
/** Bounds one request, not the work: Rust reads at most this many notes' histories. */
const MAX_SUMMARY_SLUGS = 64;

function emptyResult(): SummaryFreshnessResult {
  return { verdicts: new Map(), unavailable: new Set(), cutShort: new Set() };
}

/** Rises with each read, so Rust can stop a read a newer one for the same folder replaced. */
let lastRequest = 0;

/**
 * One call judges every named summary; a call that fails leaves each asked slug unjudged, and one
 * a newer read replaced (`cancelled`) answers `null`, which nothing shows.
 */
export async function readSummaryFreshness(
  vaultPath: string,
  slugs: readonly string[],
): Promise<SummaryFreshnessResult | null> {
  const asked = slugs.slice(0, MAX_SUMMARY_SLUGS);
  lastRequest += 1;
  try {
    const answer = await gitSummaryFreshness(vaultPath, asked, lastRequest);
    if (!answer?.checked) return emptyResult();
    return {
      verdicts: new Map(answer.verdicts.map((verdict) => [verdict.slug, verdict])),
      unavailable: new Set(answer.unavailable),
      cutShort: new Set(answer.cutShort),
    };
  } catch (error) {
    if (parseNativeError(error).code === "cancelled") return null;
    return { ...emptyResult(), unavailable: new Set(asked) };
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
        if (result && !cancelled) setFetched({ key: requestKey, result });
      });
    return () => { cancelled = true; };
  }, [requestKey, vaultRootPath, summarySlugsKey]);

  const empty = useMemo(() => emptyResult(), []);
  return fetched && fetched.key === requestKey ? fetched.result : empty;
}
