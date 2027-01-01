import type { ListedRefs } from "@/shared/contract/git-history";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";

/** What an agent does in a worktree; `changing` where no agent is seen at work and yet files changed there just now. */
export type AgentState = AgentHere["state"] | "changing";

/** What the person has to know first, first. */
export const PRESSING: readonly AgentState[] = ["waiting", "working", "changing", "open"];

/** An agent that is only open holds nothing back, and the sidebar says nothing of it. */
export const withoutIdle = (agents: ReadonlyMap<string, AgentState>): ReadonlyMap<string, AgentState> => new Map([...agents].filter(([, state]) => state !== "open"));

/** Of several sessions the state that asks for the person soonest; `null` without one. */
export const mostPressing = (states: readonly AgentState[]): AgentState | null => PRESSING.find((state) => states.includes(state)) ?? null;

/**
 * The state of the agents seen on each branch, by the branch's name, joined by the worktree's id and never by its
 * path. `changing` are the worktrees whose files change. A branch that is missing says nothing: it does not mean that nobody works there.
 */
export function agentsOnBranches(refs: ListedRefs | null, everywhere: readonly AgentHere[], changing: readonly string[] = []): ReadonlyMap<string, AgentState> {
  if (refs === null || everywhere.length + changing.length === 0) return new Map();
  const thisOne = refs.worktrees.find((worktree) => worktree.isThis)?.id ?? null;
  return new Map(
    refs.branches.flatMap((branch): [string, AgentState][] => {
      const id = branch.isCurrent ? thisOne : branch.openInWorktreeId;
      if (id === null) return [];
      const sessions = everywhere.filter((session) => session.worktreeId === id).map((session): AgentState => session.state);
      const state = mostPressing(changing.includes(id) ? [...sessions, "changing"] : sessions);
      return state === null ? [] : [[branch.name, state]];
    }),
  );
}
