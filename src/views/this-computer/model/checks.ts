import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import type { CheckRecord, EndedCheck, RunningCheck, SessionChecks, SessionFacts } from '@/widgets/work-monitor';

/** Whose checks run, who waits their turn, and whether the last result of every other session still holds. */

/** A check may wait for a file or the network; for this long it hardly does. */
const IDLE_AFTER_MS = 5 * 60_000;

export interface Runs {
  of: SessionFacts;
  check: RunningCheck;
}
export interface Ended {
  of: SessionFacts;
  check: EndedCheck;
  /** What was changed since, the last changed first. */
  changed: readonly string[];
}

export interface CheckBoard {
  /** A failure its session rests on, or a check that seems to hang: for a person to look at. */
  look: readonly (Runs | Ended)[];
  running: readonly Runs[];
  /** Who waited longest first; whose turn is next, nobody knows. */
  waiting: readonly Runs[];
  /** Since when every check that has its turn uses no CPU while others wait; `null` otherwise. */
  heldFromMs: number | null;
  changed: readonly Ended[];
  same: readonly Ended[];
  /** No check of it is known, or not what came after its last one. */
  none: readonly SessionFacts[];
}

export const isEnded = (row: Runs | Ended): row is Ended => 'changed' in row;
export const beganOf = ({ cameAtMs, startedAtMs }: RunningCheck): number => cameAtMs ?? startedAtMs;
export const waitsFrom = ({ waitedFromMs, startedAtMs }: RunningCheck): number => waitedFromMs ?? startedAtMs;

/** Git says that nothing of the worktree changed after `atMs`. */
function isUnchangedSince(activity: WorktreeActivity | undefined, atMs: number): boolean {
  if (!activity || !activity.whole || activity.onBase || activity.commits === null) return false;
  const isOlder = (at: number | null) => at !== null && at * 1000 <= atMs;
  return activity.files.every(({ changedAt }) => isOlder(changedAt)) && activity.commits.every(({ at }) => isOlder(at));
}

/** Every session stands once, but for one that runs several checks. O(sessions + checks log checks). */
export function checkBoardOf(sessions: readonly SessionFacts[], record: CheckRecord, activity: ReadonlyMap<string, WorktreeActivity>, nowMs: number): CheckBoard {
  const live = sessions.flatMap((of) => (record.get(of.session.key)?.running ?? []).map((check): Runs => ({ of, check })));
  const waiting = live.filter(({ check }) => check.isWaiting).sort((a, b) => waitsFrom(a.check) - waitsFrom(b.check));
  const running = live.filter(({ check }) => !check.isWaiting).sort((a, b) => beganOf(a.check) - beganOf(b.check));
  const isIdle = ({ check: { idleFromMs } }: Runs) => idleFromMs !== null && nowMs - idleFromMs >= IDLE_AFTER_MS;
  const holders = running.filter(({ check }) => check.cameAtMs !== null);
  const isHeld = waiting.length > 0 && holders.length > 0 && holders.every(isIdle);
  const isLookedAt = (row: Runs) => isIdle(row) && !(isHeld && row.check.cameAtMs !== null);

  const look: (Runs | Ended)[] = running.filter(isLookedAt);
  const changed: Ended[] = [];
  const same: Ended[] = [];
  const none: SessionFacts[] = [];
  const busy = new Set(live.map(({ of }) => of.session.key));
  for (const of of sessions) {
    const { key, agent } = of.session;
    if (busy.has(key)) continue;
    const known = record.get(key);
    const check = known?.ended[0];
    if (!known || !check) {
      none.push(of);
      continue;
    }
    const row: Ended = { of, check, changed: [...known.edits.keys()] };
    if (row.changed.length > 0) changed.push(row);
    else if (known.seenFromMs > check.endedAtMs && !isUnchangedSince(agent.worktreeId === null ? undefined : activity.get(agent.worktreeId), check.endedAtMs)) none.push(of);
    else if (check.outcome === 'failed' && of.quietSinceMs !== null) look.push(row);
    else same.push(row);
  }
  const byEnd = (a: Ended, b: Ended) => b.check.endedAtMs - a.check.endedAtMs;
  return {
    look: look.sort((a, b) => Number(isEnded(b)) - Number(isEnded(a))),
    running: running.filter((row) => !isLookedAt(row)),
    waiting,
    heldFromMs: isHeld ? Math.max(...holders.map(({ check }) => check.idleFromMs!)) : null,
    changed: changed.sort(byEnd),
    same: same.sort(byEnd),
    none,
  };
}

/** The same command of the session when it last passed, where it is known how long it ran by itself. */
export const lastTimeOf = ({ kind, words }: RunningCheck, checks: SessionChecks | undefined): EndedCheck | null =>
  checks?.ended.find((check) => check.kind === kind && check.words === words && check.outcome === 'passed' && check.waitedMs !== null) ?? null;

export const ranMs = ({ beganAtMs, endedAtMs }: EndedCheck): number => Math.max(0, endedAtMs - beganAtMs);

/** What the scale of the waiting ends at, and its step, in minutes. */
export function waitScale(longestMs: number): { span: number; step: number } {
  const minutes = longestMs / 60_000;
  return minutes <= 18 ? { span: 20, step: 5 } : minutes <= 56 ? { span: 60, step: 15 } : minutes <= 115 ? { span: 120, step: 30 } : { span: Math.ceil((minutes * 1.05) / 60) * 60, step: 60 };
}
