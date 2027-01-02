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

/** What was told of a branch's newest commit, as the default branch stood at `base`. It is shown until it is told anew. */
type Known = Readonly<Record<string, { landedAs: string | null; base: string }>>;
const NOTHING: Known = {};

const hashOf = (refs: ListedRefs, name: string): string | undefined =>
  refs.branches.find((branch) => branch.name === name)?.hash ?? refs.remotes.flatMap((remote) => remote.branches.filter((branch) => `${remote.name}/${branch.name}` === name))[0]?.hash;

/** A tip is asked about once for each commit the default branch stands at. */
const askedOf = (tip: string, base: string | undefined) => `${tip} ${base}`;

/** The tips whose standing is not known, the newest first. */
export function tipsToAsk(refs: ListedRefs, past: PastDefault, known: Known, asked: ReadonlySet<string>): string[] {
  const base = hashOf(refs, past.against);
  const isKnown = (tip: string) => known[tip] !== undefined && known[tip].base === base;
  const looked = refs.branches.filter(({ name, openIn }) => openIn === null && (past.commits?.[name] ?? 0) > 0).slice(0, BRANCHES_LOOKED_AT);
  return [...new Set(looked.map(({ hash }) => hash))].filter((tip) => !asked.has(askedOf(tip, base)) && !isKnown(tip)).slice(0, TIPS_AT_ONCE);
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
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!vaultPath || !refs || !past || asking.current === vaultPath) return;
    const tips = tipsToAsk(refs, past, known, asked.current);
    if (tips.length === 0) return;
    asking.current = vaultPath;
    const base = hashOf(refs, past.against);
    void branchesLanded(vaultPath, tips)
      .catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      })
      .then((told) => {
        if (asking.current === vaultPath) asking.current = null;
        if (latest.current.vaultPath !== vaultPath) return;
        // One without an answer may have had no time left. Where none has, they are not asked about again.
        const answered = new Set(told?.tips.map(({ tip }) => tip));
        for (const tip of tips) if (answered.size === 0 || answered.has(tip)) asked.current.add(askedOf(tip, base));
        remember(told === null ? { ...latest.current.known } : withTold(latest.current.known, told));
      });
  }, [vaultPath, refs, past, known, remember, latest]);
  return useMemo(() => {
    if (!past || !refs) return past;
    return { ...past, landedAs: Object.fromEntries(refs.branches.flatMap(({ name, hash }) => (known[hash]?.landedAs ? [[name, known[hash].landedAs]] : []))) };
  }, [past, refs, known]);
}
