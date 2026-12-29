import type { ListedRefs } from "@/shared/contract/git-history";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";

export type AgentState = AgentHere["state"];

/** What the person has to know first, first. */
export const PRESSING: readonly AgentState[] = ["waiting", "working", "open"];

/** Of several sessions the state that asks for the person soonest; `null` without one. */
export const mostPressing = (states: readonly AgentState[]): AgentState | null => PRESSING.find((state) => states.includes(state)) ?? null;

/**
 * The state of the agents seen on each branch, by the branch's name, joined by the worktree's id and never by its
 * path. A branch that is missing says nothing: it does not mean that nobody works there.
 */
export function agentsOnBranches(refs: ListedRefs | null, everywhere: readonly AgentHere[]): ReadonlyMap<string, AgentState> {
  if (refs === null || everywhere.length === 0) return new Map();
  const thisOne = refs.worktrees.find((worktree) => worktree.isThis)?.id ?? null;
  return new Map(
    refs.branches.flatMap((branch): [string, AgentState][] => {
      const id = branch.isCurrent ? thisOne : branch.openInWorktreeId;
      const state = id === null ? null : mostPressing(everywhere.filter((session) => session.worktreeId === id).map((session) => session.state));
      return state === null ? [] : [[branch.name, state]];
    }),
  );
}
