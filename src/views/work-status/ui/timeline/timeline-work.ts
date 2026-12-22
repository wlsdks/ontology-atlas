import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import type { TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { HeldHand, Monitor, MonitorSession } from '../../model/monitor-view';
import type { TimeWindow } from './timeline-series';

/** What the sessions did under the line: commands, failed steps, commits and tool uses. */

const BAND_AT_LEAST_MS = 30_000;
const BANDS_SHOWN = 4;
export const USE_STEP_MS = 20_000;
/** Commits this close share one mark. */
const COMMITS_TOGETHER_MS = 40_000;
/** A sample's figure is of the time since the one before it. */
export const SAMPLE_REACH_MS = 5000;

export interface SessionStep {
  session: MonitorSession;
  subagent: number | null;
  step: TrailStep;
  /** The step the session asks about: it has not begun, so nothing says it ran. */
  asked: boolean;
}

const handsOf = (session: MonitorSession, hands: ReadonlyMap<string, HeldHand>): HeldHand[] => {
  const pid = pidOfAgentKey(session.agent.key);
  return [...hands.values()].filter(hand => hand.pid === pid);
};

/** Every step of `sessions` that is still held, newest first. O(steps log steps). */
export function stepsOf(sessions: readonly MonitorSession[], hands: ReadonlyMap<string, HeldHand>): SessionStep[] {
  const all = sessions.flatMap(session => {
    const { ask, liftedBy } = session.agent;
    return handsOf(session, hands).flatMap(({ subagent, steps }) => {
      const asked = ask !== null && subagent === (liftedBy?.number ?? null) ? steps.findLast(step => step.endedAtMs === null) : undefined;
      return steps.map(step => ({ session, subagent, step, asked: step === asked }));
    });
  });
  return all.sort((a, b) => b.step.startedAtMs - a.step.startedAtMs || b.step.seq - a.step.seq);
}

const ranFor = ({ step }: SessionStep, untilMs: number) => Math.min(step.endedAtMs ?? untilMs, untilMs) - step.startedAtMs;
/** A command that only waits says nothing of what ran. */
const WAITS = new Set(['sleep', 'for', 'while', 'until', 'tail']);
const isCommand = ({ step, asked }: SessionStep) => step.tool === 'Bash' && !asked && !WAITS.has(step.line.words[0] ?? '');

/** The command that ran in the window: a test, build or the like before any other, then the longest; `null` when none did. */
export function commandIn(steps: readonly SessionStep[], { fromMs, toMs }: TimeWindow): SessionStep | null {
  const ran = steps.filter(each => isCommand(each) && each.step.startedAtMs <= toMs && (each.step.endedAtMs ?? Infinity) > fromMs);
  const known = ran.filter(({ step }) => step.line.kind !== null);
  return (known.length > 0 ? known : ran).reduce<SessionStep | null>((best, each) => (best === null || ranFor(each, toMs) > ranFor(best, toMs) ? each : best), null);
}

/** What the holders of a moment ran: a test, build or the like, the largest holder's first; else what the largest itself ran. */
export function commandOfHolders(holders: readonly { session: MonitorSession }[], steps: readonly SessionStep[], window: TimeWindow): SessionStep | null {
  const ran = holders.map(({ session }) => commandIn(steps.filter(each => each.session.key === session.key), window));
  return ran.find(each => each !== null && each.step.line.kind !== null) ?? ran[0] ?? null;
}

/** The longest commands of 30 s or more, by start. */
export function bandsOf(steps: readonly SessionStep[], { fromMs, toMs }: TimeWindow): SessionStep[] {
  return steps
    .filter(each => isCommand(each) && each.step.startedAtMs < toMs && (each.step.endedAtMs ?? Infinity) > fromMs && ranFor(each, toMs) >= BAND_AT_LEAST_MS)
    .sort((a, b) => ranFor(b, toMs) - ranFor(a, toMs))
    .slice(0, BANDS_SHOWN)
    .sort((a, b) => a.step.startedAtMs - b.step.startedAtMs);
}

/** When the step that failed ended, oldest first. */
export const failuresOf = (steps: readonly SessionStep[], { fromMs, toMs }: TimeWindow): number[] =>
  steps
    .flatMap(({ step }) => (step.failed && step.endedAtMs !== null && step.endedAtMs >= fromMs && step.endedAtMs <= toMs ? [step.endedAtMs] : []))
    .sort((a, b) => a - b);

export interface CommitMark {
  atMs: number;
  count: number;
}

/**
 * Commits made in the window, oldest first: every worktree's for this computer; for `only` one
 * session those of its worktree since it started, and none when another session works there too,
 * since Git does not say who made them. The base branch's own are never counted. O(commits x sessions).
 */
export function commitsOf({ sessions, activity }: Pick<Monitor, 'sessions' | 'activity'>, only: MonitorSession | null, { fromMs, toMs }: TimeWindow): CommitMark[] {
  const reads: (WorktreeActivity | undefined)[] = [];
  if (only === null) reads.push(...activity.values());
  else {
    const id = only.agent.worktreeId;
    if (id !== null && !sessions.some(other => other.key !== only.key && other.agent.worktreeIds.includes(id))) reads.push(activity.get(id));
  }
  const sinceMs = Math.max(fromMs, only?.agent.startedAtMs ?? 0);
  const times = new Map<string, number>();
  for (const read of reads) {
    if (!read || read.onBase) continue;
    for (const { hash, at } of read.commits ?? []) {
      if (at !== null && at * 1000 >= sinceMs && at * 1000 <= toMs) times.set(hash, at * 1000);
    }
  }
  const marks: CommitMark[] = [];
  for (const atMs of [...times.values()].sort((a, b) => a - b)) {
    const last = marks.at(-1);
    if (last && atMs - last.atMs <= COMMITS_TOGETHER_MS) last.count += 1;
    else marks.push({ atMs, count: 1 });
  }
  return marks;
}

export interface UseBin {
  atMs: number;
  /** In the order of the sessions given. */
  counts: readonly number[];
}

/** Tool uses per 20 s, only the bins that had one, and the top of their scale. O(sessions x bins). */
export function usesOf(sessions: readonly MonitorSession[], { fromMs, toMs }: TimeWindow): { bins: UseBin[]; top: number } {
  const byTime = new Map<number, number[]>();
  sessions.forEach(({ agent }, index) => {
    for (const { atMs, count } of agent.toolUsesPer20s) {
      if (atMs + USE_STEP_MS <= fromMs || atMs > toMs) continue;
      const counts = byTime.get(atMs) ?? sessions.map(() => 0);
      counts[index]! += count;
      byTime.set(atMs, counts);
    }
  });
  const bins = [...byTime].map(([atMs, counts]) => ({ atMs, counts })).sort((a, b) => a.atMs - b.atMs);
  const most = Math.max(0, ...bins.map(({ counts }) => totalOf(counts)));
  return { bins, top: most <= 5 ? 5 : Math.ceil(most / 10) * 10 };
}

export const totalOf = (counts: readonly number[]): number => counts.reduce((sum, count) => sum + count, 0);

/** The tool uses of the 20 s that hold `atMs`. */
export const usesAt = (bins: readonly UseBin[], atMs: number): number => totalOf(bins.find(bin => atMs >= bin.atMs && atMs < bin.atMs + USE_STEP_MS)?.counts ?? []);

/** From when every session's steps are known, when that is after both the window's start and the session's own. */
export function stepsKnownFromMs(sessions: readonly MonitorSession[], hands: ReadonlyMap<string, HeldHand>, { fromMs }: TimeWindow): number | null {
  const late = sessions.flatMap(session => {
    const lead = handsOf(session, hands).find(hand => hand.subagent === null);
    return lead && lead.knownSinceMs > Math.max(fromMs, session.agent.startedAtMs ?? 0) + USE_STEP_MS ? [lead.knownSinceMs] : [];
  });
  return late.length === 0 ? null : Math.max(...late);
}
