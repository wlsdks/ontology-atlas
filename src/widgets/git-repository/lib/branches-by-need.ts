import type { ListedRefs, LocalBranch, PastDefault } from "@/shared/contract/git-history";

import { PRESSING, type AgentState } from "./agents-on-branches";

/** The names a repository gives its main branch where nothing else says which it is. */
const DEFAULT_BRANCHES = ["main", "master"];

/** The local branches but the checked-out one, each once, in the first of these it fits. */
export interface BranchesByNeed {
  /** Those with an agent, the most pressing first. */
  withAgent: readonly { branch: LocalBranch; agent: AgentState }[];
  defaultBranch: LocalBranch | null;
  /** Without `isParted` every other one. Those whose files change stand first, also before their first commit. */
  notInDefault: readonly LocalBranch[];
  inDefault: readonly LocalBranch[];
  /** The others whose files change now, by name. */
  changing: ReadonlySet<string>;
  /** It is known which of them the default branch holds whole. */
  isParted: boolean;
}

export const newestFirst = (a: LocalBranch, b: LocalBranch): number => (a.committedAt === b.committedAt ? 0 : (a.committedAt ?? "") < (b.committedAt ?? "") ? 1 : -1);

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
  const rest = quiet.filter((branch) => branch.name !== defaultName).sort((a, b) => Number(changes(b)) - Number(changes(a)));
  const commits = past?.commits ?? null;
  const isHeld = (branch: LocalBranch) => commits?.[branch.name] === 0 && !changes(branch);
  return {
    withAgent,
    defaultBranch: quiet.find((branch) => branch.name === defaultName) ?? null,
    notInDefault: rest.filter((branch) => !isHeld(branch)),
    inDefault: rest.filter(isHeld),
    changing,
    isParted: commits !== null && rest.some((branch) => commits[branch.name] != null),
  };
}
