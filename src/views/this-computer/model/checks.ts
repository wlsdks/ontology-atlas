import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { USES_FROM, type CheckRecord, type EndedCheck, type RunningCheck, type SessionChecks, type SessionFacts } from '@/widgets/work-monitor';

/** Whose checks run, who waits their turn, and whether the last result of every other session still holds. */

/** A check may wait for a file or the network; for this long it hardly does. */
const IDLE_AFTER_MS = 5 * 60_000;
/** Under this a check has just begun, and its cores are not measured yet. */
export const FRESH_MS = 10_000;
/** Programs are read again within this. */
const HANDS_OVER_WITHIN_MS = 10_000;

export interface Runs {
  of: SessionFacts;
  check: RunningCheck;
  /** It ended a moment ago and keeps its place until the next one is seen to run. */
  over?: Ended;
}
export interface Ended {
  of: SessionFacts;
  check: EndedCheck;
  /** What was changed since, the last changed first. */
  changed: readonly string[];
}

/** What is known of the check that the others wait for: it works, it does nothing just now, it did nothing for long, or nobody knows it. */
export type Front = 'works' | 'rests' | 'held' | 'unknown';

export interface CheckBoard {
  /** A failure its session rests on, or a check that seems to hang: for a person to look at. */
  look: readonly (Runs | Ended)[];
  running: readonly Runs[];
  /** Who waited longest first; whose turn is next, nobody knows. */
  waiting: readonly Runs[];
  front: Front;
  /** Since when every check that has its turn uses no CPU while others wait; `null` unless `front` is `held`. */
  heldFromMs: number | null;
  changed: readonly Ended[];
  same: readonly Ended[];
  /** No check of it is known, or not what came after its last one. */
  none: readonly SessionFacts[];
}

export const isEnded = (row: Runs | Ended): row is Ended => 'changed' in row;
export const beganOf = ({ cameAtMs, startedAtMs }: RunningCheck): number => cameAtMs ?? startedAtMs;
export const waitsFrom = ({ waitedFromMs, startedAtMs }: RunningCheck): number => waitedFromMs ?? startedAtMs;

export const isIdle = ({ idleFromMs }: RunningCheck, nowMs: number): boolean => idleFromMs !== null && nowMs - idleFromMs >= IDLE_AFTER_MS;

/** It uses nothing now, and nobody saw that it did in the last minutes. */
const rests = (check: RunningCheck, nowMs: number) =>
  check.idleFromMs !== null && nowMs - beganOf(check) >= FRESH_MS && !check.curve.some(({ atMs, cores }) => cores >= USES_FROM && nowMs - atMs < IDLE_AFTER_MS);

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
  const programs = live.filter(({ check }) => !check.isWaiting);
  const holders = programs.filter(({ check }) => check.cameAtMs !== null);
  const leaving = waiting.length === 0 || holders.length > 0 ? [] : sessions.flatMap((of): Runs[] => {
    const known = record.get(of.session.key);
    const end = known?.ended[0];
    if (!known?.handingOver || end?.key !== known.handingOver.key || known.running.length > 0 || nowMs - end.endedAtMs >= HANDS_OVER_WITHIN_MS) return [];
    return [{ of, check: known.handingOver, over: { of, check: end, changed: [] } }];
  });
  const running = [...programs, ...leaving].sort((a, b) => beganOf(a.check) - beganOf(b.check));
  const isHeld = waiting.length > 0 && holders.length > 0 && holders.every(({ check }) => isIdle(check, nowMs));
  const front: Front = isHeld ? 'held' : waiting.length === 0 || leaving.length > 0 ? 'works' : holders.length === 0 ? 'unknown' : holders.every(({ check }) => rests(check, nowMs)) ? 'rests' : 'works';
  const isLookedAt = ({ check }: Runs) => isIdle(check, nowMs) && !(isHeld && check.cameAtMs !== null);

  const look: (Runs | Ended)[] = running.filter(isLookedAt);
  const changed: Ended[] = [];
  const same: Ended[] = [];
  const none: SessionFacts[] = [];
  const busy = new Set([...live, ...leaving].map(({ of }) => of.session.key));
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
    front,
    heldFromMs: isHeld ? Math.max(...holders.map(({ check }) => check.idleFromMs!)) : null,
    changed: changed.sort(byEnd),
    same: same.sort(byEnd),
    none,
  };
}

/** The same command of the session when it last passed. Where nobody saw it run it may have waited within its time, so that counts only for one that takes no lock. */
export const lastTimeOf = ({ kind, words, waitedFromMs }: RunningCheck, checks: SessionChecks | undefined): EndedCheck | null =>
  checks?.ended.find((check) => check.kind === kind && check.words === words && check.outcome === 'passed' && (check.waitedMs !== null || waitedFromMs === null)) ?? null;

export const ranMs = ({ beganAtMs, endedAtMs }: EndedCheck): number => Math.max(0, endedAtMs - beganAtMs);

/** What the scale of the waiting ends at, and its step, in minutes. */
export function waitScale(longestMs: number): { span: number; step: number } {
  const minutes = longestMs / 60_000;
  return minutes <= 18 ? { span: 20, step: 5 } : minutes <= 56 ? { span: 60, step: 15 } : minutes <= 115 ? { span: 120, step: 30 } : { span: Math.ceil((minutes * 1.05) / 60) * 60, step: 60 };
}
