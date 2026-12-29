import type { ListedRefs, LocalBranch, Moment } from '@/shared/contract/git-history';
import type { WorktreeRow } from '@/shared/contract/work-status';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { runsAgent } from '@/widgets/work-monitor';

/** What stands on a branch now, which decides what a press on the window's button does with it. */
export type BranchStand =
  | { is: 'free' }
  /** Checked out in the folder the person started from. */
  | { is: 'current' }
  | { is: 'inMain' }
  /** Git lists a worktree for it, and its folder is not there. */
  | { is: 'missing' }
  | { is: 'worktree'; folder: string }
  | { is: 'task'; task: string; agent: 'runs' | 'waits' | 'rests' }
  /** An agent works in its worktree that Atlas did not start. */
  | { is: 'outside'; folder: string; worktree: string };

export interface BranchChoice {
  /** The full name, as a start asks for it. */
  reference: string;
  name: string;
  /** The remote it is on alone; `null` for a branch that is here. */
  remote: string | null;
  subject: string;
  committedAtMs: number | null;
  /** How far it stands from the branch it follows, as of the last fetch. */
  apart: { from: string; ahead: number; behind: number } | null;
  stand: BranchStand;
}

export interface BranchesBeside {
  tasks: readonly StartedTask[];
  /** The tasks whose agent asks the person something. */
  waiting: ReadonlySet<string>;
  worktrees: readonly WorktreeRow[];
}

const timeOf = (moment: Moment | null): number | null => (moment === null ? null : Date.parse(moment));

function standOf({ isCurrent, openIn, openInWorktreeId }: LocalBranch, refs: ListedRefs, { tasks, waiting, worktrees }: BranchesBeside): BranchStand {
  if (isCurrent) return { is: 'current' };
  if (openIn === null) return { is: 'free' };
  if (openInWorktreeId === 'main') return { is: 'inMain' };
  if (refs.worktrees.find(({ path }) => path === openIn)?.isMissing) return { is: 'missing' };
  const task = tasks.find(({ folder }) => folder === openIn);
  if (task) return { is: 'task', task: task.id, agent: waiting.has(task.id) ? 'waits' : task.terminals.some(runsAgent) ? 'runs' : 'rests' };
  const worktree = worktrees.find(({ path }) => path === openIn);
  return worktree?.agentProcesses.some(({ standsHere }) => standsHere) ? { is: 'outside', folder: openIn, worktree: worktree.id } : { is: 'worktree', folder: openIn };
}

/** A new worktree can be made of the first, the next has one to start in, then those somebody works on, and last those no press can use. */
const RANK: Record<BranchStand['is'], number> = { free: 0, worktree: 1, task: 2, outside: 2, current: 3, inMain: 3, missing: 3 };

/** Every branch, by what a press can do with it, and the newest commit first among equals. One that is here and on a remote is told once, as the one here. */
export function branchChoicesOf(refs: ListedRefs, beside: BranchesBeside): BranchChoice[] {
  const here = refs.branches.map((branch): BranchChoice => {
    const { name, subject, committedAt, upstream } = branch;
    const apart = upstream?.kind === 'held' && upstream.apart !== null ? { from: upstream.name.split('/')[0]!, ...upstream.apart } : null;
    return { reference: `refs/heads/${name}`, name, remote: null, subject, committedAtMs: timeOf(committedAt), apart, stand: standOf(branch, refs, beside) };
  });
  const named = new Set(here.map(({ name }) => name));
  const onRemotes = refs.remotes
    // A start reads the remote's name up to the first slash.
    .filter(({ name: remote }) => !remote.includes('/'))
    .flatMap(({ name: remote, branches }) =>
      branches
        .filter(({ name }) => !named.has(name))
        .map(({ name, subject, committedAt }): BranchChoice => ({ reference: `refs/remotes/${remote}/${name}`, name, remote, subject, committedAtMs: timeOf(committedAt), apart: null, stand: { is: 'free' } })),
    );
  return [...here, ...onRemotes].sort((one, other) => RANK[one.stand.is] - RANK[other.stand.is] || (other.committedAtMs ?? 0) - (one.committedAtMs ?? 0));
}

export const canBeChosen = ({ stand }: BranchChoice): boolean => stand.is !== 'current' && stand.is !== 'inMain' && stand.is !== 'missing';

/** The one that stands in the tile before the person chose: the newest that is here and has no worktree yet. */
export const branchOffered = (choices: readonly BranchChoice[]): BranchChoice | null =>
  choices.find(({ remote, stand }) => remote === null && stand.is === 'free') ?? choices.find(canBeChosen) ?? null;

export const branchesNamed = (choices: readonly BranchChoice[], typed: string): BranchChoice[] => {
  const wanted = typed.trim().toLowerCase();
  return choices.filter(({ name }) => name.toLowerCase().includes(wanted));
};
