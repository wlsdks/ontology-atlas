import type { ListedRefs, LocalBranch, PastDefault } from "@/shared/contract/git-history";

import { PRESSING, type AgentState } from "./agents-on-branches";

/** The names a repository gives its main branch where nothing else says which it is. */
const DEFAULT_BRANCHES = ["main", "master"];

/** What the default branch lacks of each branch, and where it has one's changes as a commit of its own. */
export interface BranchesPast extends PastDefault {
  /** That commit, by the name of the branch. */
  landedAs?: Readonly<Record<string, string>>;
}

/** The local branches but the checked-out one, each once, in the first of these it fits. */
export interface BranchesByNeed {
  /** Those with an agent that waits or works, the most pressing first. */
  withAgent: readonly { branch: LocalBranch; agent: AgentState }[];
  defaultBranch: LocalBranch | null;
  /** Another worktree has them checked out. */
  elsewhere: readonly LocalBranch[];
  /** Without `isParted` every other one, the newest first. */
  notMerged: readonly LocalBranch[];
  /** The default branch has every commit of them, and no folder uses them. */
  merged: readonly LocalBranch[];
  /** It has their changes as one commit of its own, as a squash leaves them, and not their commits. */
  landed: readonly LocalBranch[];
  /** The others whose files change now, by name. */
  changing: ReadonlySet<string>;
  /** It is known which of them the default branch holds whole. */
  isParted: boolean;
}

export const newestFirst = (a: LocalBranch, b: LocalBranch): number => (a.committedAt === b.committedAt ? 0 : (a.committedAt ?? "") < (b.committedAt ?? "") ? 1 : -1);

/** Branches that are not merged and stand unfolded. */
export const BRANCHES_AT_A_LOOK = 10;

/** O(n log n) in the branches. `past` is `undefined` until it is counted and `null` without a default branch. */
export function branchesByNeed(refs: ListedRefs, past: BranchesPast | null | undefined, agents: ReadonlyMap<string, AgentState>): BranchesByNeed {
  const others = refs.branches.filter((branch) => !branch.isCurrent).sort(newestFirst);
  const withAgent = others
    .flatMap((branch) => {
      const agent = agents.get(branch.name);
      return agent === "waiting" || agent === "working" ? [{ branch, agent }] : [];
    })
    .sort((a, b) => PRESSING.indexOf(a.agent) - PRESSING.indexOf(b.agent));
  const carded = new Set(withAgent.map(({ branch }) => branch.name));
  const isNamed = (name: string) => refs.branches.some((branch) => branch.name === name);
  const defaultName = past === undefined ? DEFAULT_BRANCHES.find(isNamed) : past?.defaultBranch;
  const quiet = others.filter((branch) => !carded.has(branch.name));
  const rest = quiet.filter((branch) => branch.name !== defaultName);
  const free = rest.filter((branch) => branch.openIn === null);
  const commits = past?.commits ?? null;
  const isHeld = (branch: LocalBranch) => commits?.[branch.name] === 0;
  const hasLanded = (branch: LocalBranch) => !isHeld(branch) && past?.landedAs?.[branch.name] !== undefined;
  return {
    withAgent,
    defaultBranch: quiet.find((branch) => branch.name === defaultName) ?? null,
    elsewhere: rest.filter((branch) => branch.openIn !== null),
    notMerged: free.filter((branch) => !isHeld(branch) && !hasLanded(branch)),
    merged: free.filter(isHeld),
    landed: free.filter(hasLanded),
    changing: new Set(quiet.filter((branch) => agents.get(branch.name) === "changing").map((branch) => branch.name)),
    isParted: commits !== null && free.some((branch) => commits[branch.name] != null),
  };
}
