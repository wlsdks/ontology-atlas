import type { LoadRead, LoadTool, WorktreeActivity, WorktreePulse, WorktreeRow, WorktreeStanding } from '../tauri-work-status';
import type { RunningAgent } from './running-board';
import { compareText } from '../../locale-text/text-order';

/**
 * This computer's panel: one row per program group and who holds it, heaviest first; and the
 * worktree list, every worktree Git lists exactly once.
 */

/** Who started a row's programs. */
export type ComputerHolder =
  | { kind: 'agent'; agentKey: string; name: string | null; branch: string | null }
  /** `computer.holder.none`: programs in no worktree, which no agent started. */
  | { kind: 'none' }
  /** `computer.holder.unknown`: programs under an agent program Running does not list. */
  | { kind: 'unknown' };

/**
 * Why a row offers no Stop (`computer.keep.*`): `agent` the agent program itself, `inUse` a program
 * its agent runs, `notAgents` a program no agent started. `null` says nothing beyond the holder.
 */
export type ComputerKeep = 'agent' | 'inUse' | 'notAgents' | null;

export interface ComputerRow {
  key: string;
  program: LoadTool;
  holder: ComputerHolder;
  /** `null` on the first sample, before a CPU figure exists. */
  cores: number | null;
  memoryBytes: number;
  processes: number;
  keep: ComputerKeep;
}

const byWeight = (a: ComputerRow, b: ComputerRow) =>
  (b.cores ?? 0) - (a.cores ?? 0) || b.memoryBytes - a.memoryBytes || compareText(a.key, b.key);

/**
 * The panel's rows from one load sample: each listed agent's program groups, the groups of a
 * worktree whose agent programs Running does not list, and the groups in no worktree. Heaviest
 * first. Empty for a failed or missing sample, so no old figure stands. O(groups log groups).
 */
export function computerRowsOf(read: LoadRead | null, agents: readonly RunningAgent[]): ComputerRow[] {
  if (!read || read.status !== 'read') return [];
  const rows: ComputerRow[] = [];
  const credited = new Set<string>();
  for (const agent of agents) {
    if (agent.pid === null) continue;
    const load = read.sessions[String(agent.pid)];
    if (!load) continue;
    for (const id of agent.worktreeIds) credited.add(id);
    const holder: ComputerHolder = { kind: 'agent', agentKey: agent.key, name: agent.name, branch: agent.branch };
    for (const group of load.groups) {
      rows.push({
        key: `${agent.key}:${group.tool}`,
        program: group.tool,
        holder,
        cores: group.cpuCores,
        memoryBytes: group.memoryBytes,
        processes: group.count,
        keep: group.tool === 'agent' ? 'agent' : 'inUse',
      });
    }
  }
  for (const [worktreeId, load] of Object.entries(read.worktrees)) {
    if (credited.has(worktreeId)) continue;
    for (const group of load.groups) {
      rows.push({ key: `worktree:${worktreeId}:${group.tool}`, program: group.tool, holder: { kind: 'unknown' }, cores: group.cpuCores, memoryBytes: group.memoryBytes, processes: group.count, keep: null });
    }
  }
  for (const group of read.outside) {
    rows.push({ key: `outside:${group.tool}`, program: group.tool, holder: { kind: 'none' }, cores: group.cpuCores, memoryBytes: group.memoryBytes, processes: group.count, keep: 'notAgents' });
  }
  return rows.sort(byWeight);
}

/** The files a row may name as an agent's own: uncommitted first, then committed on the branch. */
export interface CreditedFiles {
  names: string[];
  /** Every file, so "+N" stays true past the names read. */
  total: number;
}

/**
 * The files of a worktree credited to its agent, or `null` when two or more agents share the
 * folder (none of them may claim a file) or nothing was read. O(files).
 */
export function creditedFilesOf(activity: WorktreeActivity | undefined, holders: number): CreditedFiles | null {
  if (!activity || holders > 1) return null;
  const uncommitted = activity.files.map(file => file.path);
  const names = [...new Set([...uncommitted, ...activity.committedFiles])];
  const moreUncommitted = Math.max(0, (activity.uncommitted ?? uncommitted.length) - uncommitted.length);
  const moreCommitted = Math.max(0, (activity.committedCount ?? activity.committedFiles.length) - activity.committedFiles.length);
  return { names, total: names.length + moreUncommitted + moreCommitted };
}

export interface WorktreeTableRow {
  id: string;
  path: string;
  branch: string | null;
  mainCheckout: boolean;
  missing: boolean;
  standing: WorktreeStanding;
  merged: boolean;
  ahead: number | null;
  behind: number | null;
  uncommitted: number | null;
  /** The newest of its last commit, a file written, and a counted change; `null` when none is known. */
  lastChangeAtMs: number | null;
  /** The agents at work in it, by key; empty is "no agent". */
  agentKeys: string[];
}

export interface WorktreeTable {
  rows: WorktreeTableRow[];
  count: number;
  /** Worktrees no agent is at work in. */
  free: number;
  merged: number;
}

/**
 * Every worktree Git lists, the main checkout included, exactly once and in Git's order, with the
 * agents at work in it. O(worktrees + agents).
 */
export function worktreeTableOf(
  worktrees: readonly WorktreeRow[],
  activity: ReadonlyMap<string, WorktreeActivity>,
  pulse: Readonly<Record<string, WorktreePulse>> | null,
  agents: readonly RunningAgent[],
): WorktreeTable {
  const agentsIn = new Map<string, string[]>();
  for (const agent of agents) {
    if (agent.state === 'endedWithWork') continue;
    for (const id of agent.worktreeIds) agentsIn.set(id, [...(agentsIn.get(id) ?? []), agent.key]);
  }
  const seen = new Set<string>();
  const rows: WorktreeTableRow[] = [];
  for (const worktree of worktrees) {
    if (seen.has(worktree.id)) continue;
    seen.add(worktree.id);
    const read = activity.get(worktree.id);
    const fileTimes = (read?.files ?? []).map(file => (file.changedAt === null ? null : file.changedAt * 1000));
    const times = [worktree.lastCommitAt === null ? null : worktree.lastCommitAt * 1000, ...fileTimes, pulse?.[worktree.id]?.lastChangeAtMs ?? null].filter(
      (time): time is number => time !== null,
    );
    rows.push({
      id: worktree.id,
      path: worktree.path,
      branch: worktree.branch,
      mainCheckout: worktree.mainCheckout,
      missing: worktree.missing,
      standing: worktree.standing,
      merged: worktree.standing === 'merged',
      ahead: worktree.ahead,
      behind: read?.behind ?? null,
      uncommitted: read?.uncommitted ?? null,
      lastChangeAtMs: times.length > 0 ? Math.max(...times) : null,
      agentKeys: agentsIn.get(worktree.id) ?? [],
    });
  }
  return {
    rows,
    count: rows.length,
    free: rows.filter(row => row.agentKeys.length === 0).length,
    merged: rows.filter(row => row.merged).length,
  };
}
