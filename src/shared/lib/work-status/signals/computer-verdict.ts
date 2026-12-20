import type { LoadRead, MacLoad, MemoryPressure, WorktreeLoad } from '../tauri-work-status';

/** `first`: no sample yet. `unread`: the last sample failed, so no figure stands. */
export type ComputerVerdict = 'first' | 'calm' | 'busy' | 'over' | 'unread';

/** The line that set a busy or overloaded verdict: `computer.cause.*`. */
export type ComputerCause = 'pressureCritical' | 'pressureHigh' | 'queue' | 'gpu';

/** Load per core at which the computer is busy, and overloaded. */
export const BUSY_TIMES = 1;
export const OVER_TIMES = 2.5;
/** Load per core under which a held verdict steps down: from busy, and from overloaded. */
const CALM_UNDER_TIMES = 0.8;
const BUSY_UNDER_TIMES = 2;
/** Samples in a row a change waits for: 30 s at one sample in five seconds. */
export const HOLD_SAMPLES = 6;
/** Samples the fit averages worktrees at work over: 5 minutes at one sample in five seconds. */
export const FIT_SAMPLES = 60;
/** A worktree is at work from this many cores busy under an agent. */
export const AT_WORK_CORES = 0.1;

type Level = 'calm' | 'busy' | 'over';
const RANK: Readonly<Record<Level, number>> = { calm: 0, busy: 1, over: 2 };
const LEVELS: readonly Level[] = ['calm', 'busy', 'over'];

/** What carries from one sample to the next: the level held, the runs toward a change, the fit's window. */
interface Hold {
  level: Level;
  /** Samples in a row above `level`, and the lowest level they reached. */
  upRun: number;
  upTo: Level;
  /** Samples in a row under `level`'s step-down line. */
  downRun: number;
  /** Worktrees at work in each of the last `FIT_SAMPLES` good samples, oldest first. */
  atWorkWindow: readonly number[];
}

/** What the computer row says of the samples so far. */
export interface ComputerJudgement {
  verdict: ComputerVerdict;
  cause: ComputerCause | null;
  /** The 1-minute load average per core, `computer.queue`; `null` without a load average. */
  queueTimes: number | null;
  /** Worktrees at work in this sample. */
  atWork: number;
  /** About how many worktrees this computer keeps up with; `null` without a 5-minute load average or with no worktree using CPU in the window. */
  fit: number | null;
  /** `null` before the first good sample, which then sets the verdict at once. */
  hold: Hold | null;
}

export const FIRST_JUDGEMENT: ComputerJudgement = { verdict: 'first', cause: null, queueTimes: null, atWork: 0, fit: null, hold: null };

const perCore = (load: number | null | undefined, mac: MacLoad) => (load == null || mac.coreCount <= 0 ? null : load / mac.coreCount);

/** Worktrees whose processes under an agent keep at least `AT_WORK_CORES` busy. O(worktrees). */
export function worktreesAtWork(worktrees: Readonly<Record<string, WorktreeLoad>>): number {
  return Object.values(worktrees).filter(load => (load.cpuCores ?? 0) >= AT_WORK_CORES).length;
}

/**
 * floor(A × 2.5 ÷ r5), at least 1: A the worktrees at work averaged over the window, r5 the 5-minute
 * load per core. With A at 0 no worktree used CPU, so there is nothing to scale and no estimate. O(window).
 */
export function fitOf(atWorkWindow: readonly number[], loadPerCore5: number | null): number | null {
  if (loadPerCore5 === null || loadPerCore5 <= 0 || atWorkWindow.length === 0) return null;
  const averageAtWork = atWorkWindow.reduce((sum, count) => sum + count, 0) / atWorkWindow.length;
  if (averageAtWork === 0) return null;
  return Math.max(1, Math.floor((averageAtWork * OVER_TIMES) / loadPerCore5));
}

/** The level one sample reaches at the rising lines, as the first sample is judged. */
function levelAt(times: number | null, pressure: MemoryPressure, gpuHeld: boolean): Level {
  if (pressure === 'critical' || (times !== null && times >= OVER_TIMES)) return 'over';
  if (pressure === 'warning' || (times !== null && times >= BUSY_TIMES) || gpuHeld) return 'busy';
  return 'calm';
}

/** Whether one sample sits under the line `level` steps down from; a missing load average does. */
function underStepDown(level: Level, times: number | null, pressure: MemoryPressure, gpuHeld: boolean): boolean {
  if (level === 'over') return pressure !== 'critical' && (times === null || times < BUSY_UNDER_TIMES);
  if (level === 'busy') return pressure === 'normal' && !gpuHeld && (times === null || times < CALM_UNDER_TIMES);
  return false;
}

/** The held level after one sample: up to the lowest level of six samples above it, down one level after six under its line. */
function nextHold(previous: Hold | null, reached: Level, under: boolean, atWorkWindow: readonly number[]): Hold {
  if (!previous) return { level: reached, upRun: 0, upTo: reached, downRun: 0, atWorkWindow };
  const above = RANK[reached] > RANK[previous.level];
  const upRun = above ? previous.upRun + 1 : 0;
  const lowestOfRun = previous.upRun > 0 && RANK[previous.upTo] < RANK[reached] ? previous.upTo : reached;
  const upTo = above ? lowestOfRun : previous.level;
  const downRun = under ? previous.downRun + 1 : 0;
  if (upRun >= HOLD_SAMPLES) return { level: upTo, upRun: 0, upTo, downRun: 0, atWorkWindow };
  if (downRun >= HOLD_SAMPLES) {
    const lower = LEVELS[RANK[previous.level] - 1] ?? previous.level;
    return { level: lower, upRun: 0, upTo: lower, downRun: 0, atWorkWindow };
  }
  return { level: previous.level, upRun, upTo, downRun, atWorkWindow };
}

/** The line that keeps `level` standing now, read from the sample itself. */
function causeOf(level: Level, times: number | null, pressure: MemoryPressure, gpuHeld: boolean): ComputerCause | null {
  if (level === 'calm') return null;
  if (pressure === 'critical') return 'pressureCritical';
  if (level === 'busy' && pressure === 'warning') return 'pressureHigh';
  if (times !== null && times >= BUSY_TIMES) return 'queue';
  if (pressure === 'warning') return 'pressureHigh';
  if (gpuHeld) return 'gpu';
  // Held while it waits to step down: the queue figure still stands, under the line that raised it.
  return times === null ? null : 'queue';
}

/**
 * The verdict after one more sample. The first good sample sets it at once: overloaded from 2.5
 * times the cores' work or critical memory pressure, busy from 1.0 times, high pressure or a held
 * GPU line, else room to spare. After that a change waits `HOLD_SAMPLES` in a row: up at those
 * lines, down only under 0.8 or 2.0 times, one level at a time. A failed sample says not read,
 * keeps the level and breaks every run. O(`FIT_SAMPLES`).
 */
export function nextJudgement(previous: ComputerJudgement, read: LoadRead, gpuHeld: boolean): ComputerJudgement {
  const mac = read.status === 'read' ? read.mac : null;
  const held = previous.hold;
  if (!mac) {
    const hold = held && { ...held, upRun: 0, upTo: held.level, downRun: 0 };
    return { verdict: 'unread', cause: null, queueTimes: null, atWork: 0, fit: null, hold };
  }
  const times = perCore(mac.loadAverage1, mac);
  const atWork = worktreesAtWork(read.worktrees);
  const atWorkWindow = [...(held?.atWorkWindow ?? []), atWork].slice(-FIT_SAMPLES);
  const reached = levelAt(times, mac.pressure, gpuHeld);
  const under = held !== null && underStepDown(held.level, times, mac.pressure, gpuHeld);
  const hold = nextHold(held, reached, under, atWorkWindow);
  return {
    verdict: hold.level,
    cause: causeOf(hold.level, times, mac.pressure, gpuHeld),
    queueTimes: times,
    atWork,
    fit: fitOf(atWorkWindow, perCore(mac.loadAverage5, mac)),
    hold,
  };
}
