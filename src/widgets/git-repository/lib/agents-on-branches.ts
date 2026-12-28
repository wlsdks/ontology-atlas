import type { ListedRefs } from "@/shared/contract/git-history";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";

export type AgentState = AgentHere["state"];

/** What the person has to know first, first. */
const PRESSING: readonly AgentState[] = ["waiting", "working", "open"];

/** Of several sessions the state that asks for the person soonest; `null` without one. */
export const mostPressing = (states: readonly AgentState[]): AgentState | null => PRESSING.find((state) => states.includes(state)) ?? null;

/**
 * The state of the agents seen on each branch, by the branch's name. `here` are the sessions of the open
 * folder's own worktree. A branch that is missing says nothing: it does not mean that nobody works there.
 */
export function agentsOnBranches(refs: ListedRefs | null, here: readonly AgentHere[]): ReadonlyMap<string, AgentState> {
  const state = mostPressing(here.map((session) => session.state));
  const current = refs?.branches.find((branch) => branch.isCurrent)?.name;
  return new Map(state !== null && current !== undefined ? [[current, state]] : []);
}
