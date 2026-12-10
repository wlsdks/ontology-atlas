import type { LoadRead, MacLoad, WorktreeLoad } from '../tauri-work-status';

/** `first`: no sample yet. `unread`: the last sample failed, so no figure stands. */
export type ComputerVerdict = 'first' | 'calm' | 'busy' | 'over' | 'unread';

/** The line that set a busy or overloaded verdict: `computer.cause.*`. */
export type ComputerCause = 'pressureCritical' | 'pressureHigh' | 'queue' | 'gpu';

/** Load per core at which the computer is busy, and overloaded. */
export const BUSY_TIMES = 1;
export const OVER_TIMES = 2.5;
/** A worktree is at work from this many cores busy under an agent. */
export const AT_WORK_CORES = 0.1;

/** What the computer row says of one sample. */
export interface ComputerJudgement {
  verdict: ComputerVerdict;
  cause: ComputerCause | null;
  /** The 1-minute load average per core, `computer.queue`; `null` without a load average. */
  queueTimes: number | null;
  /** Worktrees at work in this sample. */
  atWork: number;
  /** About how many worktrees this computer keeps up with; `null` without a 5-minute load average. */
  fit: number | null;
}

export const FIRST_JUDGEMENT: ComputerJudgement = { verdict: 'first', cause: null, queueTimes: null, atWork: 0, fit: null };
const UNREAD: ComputerJudgement = { verdict: 'unread', cause: null, queueTimes: null, atWork: 0, fit: null };

const perCore = (load: number | null | undefined, mac: MacLoad) => (load == null || mac.coreCount <= 0 ? null : load / mac.coreCount);

/** Worktrees whose processes under an agent keep at least `AT_WORK_CORES` busy. O(worktrees). */
export function worktreesAtWork(worktrees: Readonly<Record<string, WorktreeLoad>>): number {
  return Object.values(worktrees).filter(load => (load.cpuCores ?? 0) >= AT_WORK_CORES).length;
}

/** floor(at work × 2.5 ÷ the 5-minute load per core), at least 1. */
function fitOf(atWork: number, mac: MacLoad): number | null {
  const load5 = perCore(mac.loadAverage5, mac);
  return load5 === null || load5 <= 0 ? null : Math.max(1, Math.floor((atWork * OVER_TIMES) / load5));
}

/**
 * The verdict of one sample by the first-sample rule: overloaded from 2.5 times the cores' work or
 * critical memory pressure, busy from 1.0 times, high pressure or a held GPU line, else room to
 * spare. Each sample is judged alone; holding a change over six samples is not built yet, so
 * `_previous` is unread.
 */
export function nextJudgement(_previous: ComputerJudgement, read: LoadRead, gpuHeld: boolean): ComputerJudgement {
  const mac = read.status === 'read' ? read.mac : null;
  if (!mac) return UNREAD;
  const times = perCore(mac.loadAverage1, mac);
  const atWork = worktreesAtWork(read.worktrees);
  const judged = { queueTimes: times, atWork, fit: fitOf(atWork, mac) };
  if (mac.pressure === 'critical') return { verdict: 'over', cause: 'pressureCritical', ...judged };
  if (times !== null && times >= OVER_TIMES) return { verdict: 'over', cause: 'queue', ...judged };
  if (mac.pressure === 'warning') return { verdict: 'busy', cause: 'pressureHigh', ...judged };
  if (times !== null && times >= BUSY_TIMES) return { verdict: 'busy', cause: 'queue', ...judged };
  if (gpuHeld) return { verdict: 'busy', cause: 'gpu', ...judged };
  return { verdict: 'calm', cause: null, ...judged };
}
