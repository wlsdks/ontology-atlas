import { useEffect, useMemo, useRef } from "react";

import type { LandedTips, ListedRefs, PastDefault } from "@/shared/contract/git-history";
import { branchesLanded } from "@/shared/lib/git/repository/refs";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { BranchesPast } from "@/widgets/git-repository";

/** As many as Rust answers at once. */
const TIPS_AT_ONCE = 16;
/** Git compares a whole branch for each, so only the newest are asked about. */
const BRANCHES_LOOKED_AT = 64;

/** What was told of a branch's newest commit: `null` holds for `base` alone, a landing for good. */
type Known = Readonly<Record<string, { landedAs: string | null; base: string }>>;
const NOTHING: Known = {};

const hashOf = (refs: ListedRefs, name: string): string | undefined =>
  refs.branches.find((branch) => branch.name === name)?.hash ?? refs.remotes.flatMap((remote) => remote.branches.filter((branch) => `${remote.name}/${branch.name}` === name))[0]?.hash;

/** The tips whose standing is not known, the newest first. */
export function tipsToAsk(refs: ListedRefs, past: PastDefault, known: Known, asked: ReadonlySet<string>): string[] {
  const base = hashOf(refs, past.against);
  const isKnown = (tip: string) => known[tip] !== undefined && (known[tip].landedAs !== null || known[tip].base === base);
  const looked = refs.branches.filter(({ name, openIn }) => openIn === null && (past.commits?.[name] ?? 0) > 0).slice(0, BRANCHES_LOOKED_AT);
  return [...new Set(looked.map(({ hash }) => hash))].filter((tip) => !asked.has(tip) && !isKnown(tip)).slice(0, TIPS_AT_ONCE);
}

const withTold = (known: Known, { base, tips }: LandedTips): Known => ({ ...known, ...Object.fromEntries(tips.map(({ tip, landedAs }) => [tip, { landedAs, base }])) });

/**
 * `past` with the branches whose changes the default branch has as one commit of its own, as GitHub's squash leaves
 * them. They are looked for after the counts are on the screen, one request at a time, until the page is left.
 */
export function useLandedBranches(vaultPath: string | null, refs: ListedRefs | null, past: PastDefault | null | undefined): BranchesPast | null | undefined {
  const [known, remember] = useArrivalMemory<Known>(vaultPath && `${vaultPath}:git-landed`, NOTHING);
  const latest = useLatestRef({ vaultPath, known });
  const asking = useRef<string | null>(null);
  /** One that Git could not tell is not asked for again before the page is opened anew. */
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!vaultPath || !refs || !past || asking.current === vaultPath) return;
    const tips = tipsToAsk(refs, past, known, asked.current);
    if (tips.length === 0) return;
    asking.current = vaultPath;
    void branchesLanded(vaultPath, tips)
      .catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      })
      .then((told) => {
        for (const tip of tips) asked.current.add(tip);
        if (asking.current === vaultPath) asking.current = null;
        if (latest.current.vaultPath === vaultPath) remember(told === null ? { ...latest.current.known } : withTold(latest.current.known, told));
      });
  }, [vaultPath, refs, past, known, remember, latest]);
  return useMemo(() => {
    if (!past || !refs) return past;
    return { ...past, landedAs: Object.fromEntries(refs.branches.flatMap(({ name, hash }) => (known[hash]?.landedAs ? [[name, known[hash].landedAs]] : []))) };
  }, [past, refs, known]);
}
