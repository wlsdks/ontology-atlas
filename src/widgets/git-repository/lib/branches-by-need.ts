import type { ListedRefs, LocalBranch, PastDefault } from "@/shared/contract/git-history";

import { PRESSING, type AgentState } from "./agents-on-branches";

/** The names a repository gives its main branch where nothing else says which it is. */
const DEFAULT_BRANCHES = ["main", "master"];

/** The local branches but the checked-out one, each once, in the first of these it fits. */
export interface BranchesByNeed {
  /** Those with an agent, the most pressing first. */
  withAgent: readonly { branch: LocalBranch; agent: AgentState }[];
  defaultBranch: LocalBranch | null;
  /** Without `isParted` every other one, the newest first. One whose files change stands among those seen at a look, also before its first commit. */
  notInDefault: readonly LocalBranch[];
  inDefault: readonly LocalBranch[];
  /** The others whose files change now, by name. */
  changing: ReadonlySet<string>;
  /** It is known which of them the default branch holds whole. */
  isParted: boolean;
}

export const newestFirst = (a: LocalBranch, b: LocalBranch): number => (a.committedAt === b.committedAt ? 0 : (a.committedAt ?? "") < (b.committedAt ?? "") ? 1 : -1);

/** Branches that are not in the default one and stand unfolded. */
export const BRANCHES_AT_A_LOOK = 10;

/** `branches` in their order, but for those `isWanted` that would be folded: they take the last places seen at a look. */
function withinALook(branches: readonly LocalBranch[], isWanted: (branch: LocalBranch) => boolean): readonly LocalBranch[] {
  const late = branches.slice(BRANCHES_AT_A_LOOK).filter(isWanted);
  if (late.length === 0) return branches;
  const seen = branches.slice(0, BRANCHES_AT_A_LOOK);
  const givesWay = new Set(seen.filter((branch) => !isWanted(branch)).slice(-late.length));
  const ahead = new Set([...seen.filter((branch) => !givesWay.has(branch)), ...late.slice(0, givesWay.size)]);
  return [...ahead, ...branches.filter((branch) => !ahead.has(branch))];
}

/** O(n log n) in the branches. `past` is `undefined` until it is counted and `null` without a default branch. */
export function branchesByNeed(refs: ListedRefs, past: PastDefault | null | undefined, agents: ReadonlyMap<string, AgentState>): BranchesByNeed {
  const others = refs.branches.filter((branch) => !branch.isCurrent).sort(newestFirst);
  const withAgent = others
    .flatMap((branch) => {
      const agent = agents.get(branch.name);
      return agent === undefined || agent === "changing" ? [] : [{ branch, agent }];
    })
    .sort((a, b) => PRESSING.indexOf(a.agent) - PRESSING.indexOf(b.agent));
  const isNamed = (name: string) => refs.branches.some((branch) => branch.name === name);
  const defaultName = past === undefined ? DEFAULT_BRANCHES.find(isNamed) : past?.defaultBranch;
  const quiet = others.filter((branch) => !withAgent.some((one) => one.branch === branch));
  const changing = new Set(quiet.filter((branch) => agents.get(branch.name) === "changing").map((branch) => branch.name));
  const changes = (branch: LocalBranch) => changing.has(branch.name);
  const rest = quiet.filter((branch) => branch.name !== defaultName);
  const commits = past?.commits ?? null;
  const isHeld = (branch: LocalBranch) => commits?.[branch.name] === 0 && !changes(branch);
  return {
    withAgent,
    defaultBranch: quiet.find((branch) => branch.name === defaultName) ?? null,
    notInDefault: withinALook(rest.filter((branch) => !isHeld(branch)), changes),
    inDefault: rest.filter(isHeld),
    changing,
    isParted: commits !== null && rest.some((branch) => commits[branch.name] != null),
  };
}
