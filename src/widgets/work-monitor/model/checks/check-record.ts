import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import { overAtOf, type HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import type { CommandLoad, LoadRead, StepKind, TrailStep, WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../monitor-view';
import { commandsOfSteps } from './command-of-step';

/**
 * The checks of each session: those that run or wait their turn, and the last ones that ended. Steps are held for
 * fifteen minutes and a check may wait for longer, so what was seen of one is kept here, in page memory only.
 */

const CHECKS = ['test', 'browserTest', 'rustTest', 'typecheck', 'lint', 'build', 'rustBuild'] as const satisfies readonly StepKind[];
export type CheckKind = (typeof CHECKS)[number];
/** `ended`: nobody said how, or its command could hide a failure. */
export type CheckOutcome = 'passed' | 'failed' | 'stopped' | 'ended';

export interface CurvePoint {
  atMs: number;
  cores: number;
}

interface Check {
  key: string;
  kind: CheckKind;
  /** The command as a step's line shows it. */
  words: string;
  startedAtMs: number;
}

export interface RunningCheck extends Check {
  /** When it first asked for a lock that others take too; `null` for one without. */
  waitedFromMs: number | null;
  /** When that lock became its own. */
  cameAtMs: number | null;
  isWaiting: boolean;
  /** `null` while its programs are not read. */
  cores: number | null;
  memoryBytes: number | null;
  /** Since when it used no CPU at all, while it had its turn. */
  idleFromMs: number | null;
  /** The cores it used since its turn came, as far as they were read, the oldest first. */
  curve: readonly CurvePoint[];
  /** By which its process is found again. */
  processStartedAtMs: number | null;
}

export interface EndedCheck extends Check {
  endedAtMs: number;
  /** When it began to run. */
  beganAtMs: number;
  /** How long it waited before; `null` where nobody saw it run, so that its waiting may lie in its time. */
  waitedMs: number | null;
  outcome: CheckOutcome;
}

export interface SessionChecks {
  /** The oldest first. */
  running: readonly RunningCheck[];
  /** The newest first. */
  ended: readonly EndedCheck[];
  /** Its newest ended check as it last ran, where that had a turn to give on. */
  handingOver: RunningCheck | null;
  /** The files changed since the last check began, by when each was last: by the agent's own tools, or as Git tells it of its worktree. */
  edits: ReadonlyMap<string, number>;
  /** Everything after this was seen. */
  seenFromMs: number;
  seenToMs: number;
}

/** By `MonitorSession.key`. */
export type CheckRecord = ReadonlyMap<string, SessionChecks>;
export const NO_CHECKS: CheckRecord = new Map();

const MOST_ENDED = 14;
const MOST_EDITS = 200;
const MOST_POINTS = 240;
/** Two points further apart than this have a time between them that nobody read. */
export const LEFT_AFTER_MS = 60_000;
/** Less reads as 0.0. */
export const USES_FROM = 0.05;
/** A program is there this long after its step began, or it never was. */
const STARTS_WITHIN_MS = 10_000;
/** A command that only waits says nothing of what ran. */
const ONLY_WAITS: ReadonlySet<string> = new Set(['sleep', 'for', 'while', 'until', 'tail']);
const EDITS: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

const isCheckKind = (kind: StepKind | null): kind is CheckKind => CHECKS.some((check) => check === kind);
export const onlyWaits = (step: TrailStep): boolean => ONLY_WAITS.has(step.line.words[0] ?? '');
/** Which check of its session a step is; its number in the trail changes when the trail is read anew. */
export const checkKeyOf = (subagent: number | null, step: TrailStep): string => `${subagent ?? 0}:${step.startedAtMs}:${step.line.words.join(' ')}`;

export function outcomeOf({ behind, failed, endIsProof }: TrailStep): CheckOutcome {
  if (failed || behind?.end === 'failed') return 'failed';
  if (behind?.end === 'stopped') return 'stopped';
  return endIsProof && (behind === null || behind.end === 'completed') ? 'passed' : 'ended';
}

/** Half as many points once they are too many, each the mean of two, so that a long check keeps its whole shape. */
function withPoint(curve: readonly CurvePoint[], point: CurvePoint): readonly CurvePoint[] {
  if ((curve.at(-1)?.atMs ?? -Infinity) >= point.atMs) return curve;
  const all = [...curve, point];
  if (all.length <= MOST_POINTS) return all;
  return all.flatMap((one, index) => (index % 2 === 1 ? [] : [{ atMs: one.atMs, cores: (one.cores + (all[index + 1] ?? one).cores) / 2 }]));
}

interface SampleOf {
  /** When the reading began at the earliest. */
  atMs: number;
  commands: readonly CommandLoad[];
  /** The reading had CPU figures. */
  isWhole: boolean;
}

/** `check` with what its process does in this reading. */
function seenRunning(check: RunningCheck, { turn, cpuCores, memoryBytes, startedAtMs }: CommandLoad, { atMs, isWhole }: SampleOf): RunningCheck {
  const isWaiting = turn !== null && turn.cameAtMs === null;
  const cores = cpuCores ?? 0;
  // Nobody saw what it used while the page was left.
  const wasLeft = atMs - (check.curve.at(-1)?.atMs ?? atMs) > LEFT_AFTER_MS;
  const idleFromMs = isWaiting ? null : !isWhole ? check.idleFromMs : cores < USES_FROM ? (wasLeft ? atMs : (check.idleFromMs ?? atMs)) : null;
  return {
    ...check, isWaiting, idleFromMs, memoryBytes,
    // A command of several checks may have given its lock back: what it waited stays told.
    waitedFromMs: turn?.waitedFromMs ?? check.waitedFromMs,
    cameAtMs: turn === null ? check.cameAtMs : turn.cameAtMs,
    cores: isWhole ? cores : check.cores,
    curve: isWhole && !isWaiting ? withPoint(check.curve, { atMs, cores }) : check.curve,
    processStartedAtMs: startedAtMs,
  };
}

function endedOf({ key, kind, words, startedAtMs, waitedFromMs, cameAtMs, processStartedAtMs }: RunningCheck, endedAtMs: number, outcome: CheckOutcome): EndedCheck {
  return {
    key, kind, words, startedAtMs, endedAtMs, outcome,
    beganAtMs: cameAtMs ?? startedAtMs,
    waitedMs: processStartedAtMs === null ? null : waitedFromMs === null ? 0 : Math.max(0, (cameAtMs ?? endedAtMs) - waitedFromMs),
  };
}

function withEnded(ended: readonly EndedCheck[], more: readonly EndedCheck[]): readonly EndedCheck[] {
  const byKey = new Map(ended.map((check) => [check.key, check]));
  for (const check of more) {
    const known = byKey.get(check.key);
    // The agent's word on an end that was only seen comes later, and only the first look saw it wait.
    if (!known) byKey.set(check.key, check);
    else if (known.outcome === 'ended' && check.outcome !== 'ended') byKey.set(check.key, { ...check, beganAtMs: known.beganAtMs, waitedMs: known.waitedMs });
  }
  return [...byKey.values()].sort((a, b) => b.endedAtMs - a.endedAtMs).slice(0, MOST_ENDED);
}

export interface CheckReading {
  sessions: readonly MonitorSession[];
  hands: HeldHands;
  worktrees: readonly WorktreeRow[];
  activity: ReadonlyMap<string, WorktreeActivity>;
  /** The last reading of the programs, and when it began at the earliest; `null` while there is none. */
  sample: { read: LoadRead; atMs: number } | null;
  nowMs: number;
}

interface Step {
  key: string;
  step: TrailStep;
}

const NOT_SEEN = { waitedFromMs: null, cameAtMs: null, isWaiting: false, cores: null, memoryBytes: null, idleFromMs: null, curve: [], processStartedAtMs: null };

/** The checks among `steps`, each as it runs now or as it ended. */
function checksNow({ running: before, ended: over }: Pick<SessionChecks, 'running' | 'ended'>, steps: readonly Step[], sample: SampleOf | null, nowMs: number): { running: RunningCheck[]; ended: EndedCheck[] } {
  const processOf = sample === null ? new Map<string, CommandLoad>() : commandsOfSteps(steps.map(({ key, step }) => ({ key, startedAtMs: step.startedAtMs, overAtMs: overAtOf(step) })), sample.commands);
  const earlier = new Map(before.map((check) => [check.key, check]));
  const isOver = new Set(over.map((check) => check.key));
  const running: RunningCheck[] = [];
  const ended: EndedCheck[] = [];
  for (const { key, step } of steps) {
    const { line: { kind, words }, startedAtMs, behind } = step;
    if (!isCheckKind(kind) || onlyWaits(step)) continue;
    const known = earlier.get(key);
    const check = known ?? { ...NOT_SEEN, key, kind, words: words.join(' '), startedAtMs };
    earlier.delete(key);
    const overAtMs = overAtOf(step);
    const process = processOf.get(key);
    // Programs are read more often than steps, so an end is seen before it is told; that of a command in the background may never be.
    const isSeenGone = known !== undefined && known.processStartedAtMs !== null && sample !== null && !sample.commands.some((command) => command.startedAtMs === known.processStartedAtMs);
    const isGone = process === undefined && sample !== null && (isSeenGone || (behind !== null && sample.atMs > startedAtMs + STARTS_WITHIN_MS));
    if (overAtMs !== null) ended.push(endedOf(check, overAtMs, outcomeOf(step)));
    else if (isGone) ended.push(endedOf(check, sample.atMs, 'ended'));
    else if (isOver.has(key)) continue;
    // The steps are read first: whether a new one runs or waits is known a moment later.
    else if (known || process || sample === null || sample.atMs > startedAtMs || nowMs - startedAtMs > STARTS_WITHIN_MS) running.push(process && sample ? seenRunning(check, process, sample) : check);
  }
  // One whose step is held no more: its process alone still tells of it.
  for (const check of earlier.values()) {
    const process = sample?.commands.find(({ startedAtMs }) => startedAtMs === check.processStartedAtMs);
    if (sample === null) running.push(check);
    else if (process) running.push(seenRunning(check, process, sample));
    else ended.push(endedOf(check, sample.atMs, 'ended'));
  }
  return { running: running.sort((a, b) => a.startedAtMs - b.startedAtMs), ended };
}

/** Each file of `worktree` the agent's own tools changed, with when; what lies outside it changes no result. */
function editsOf(steps: readonly Step[], worktree: string | null): (readonly [file: string, atMs: number])[] {
  return steps.flatMap(({ step: { tool, line, failed, endedAtMs } }) => {
    if (!EDITS.has(tool) || failed || endedAtMs === null) return [];
    const path = line.words.join(' ');
    const file = worktree !== null && path.startsWith(`${worktree}/`) ? path.slice(worktree.length + 1) : path;
    return /^([/~]|\.\.\/)/.test(file) ? [] : [[file, endedAtMs] as const];
  });
}

function afterReading(before: SessionChecks | undefined, steps: readonly Step[], sample: SampleOf | null, { worktree, activity, knownSinceMs, nowMs }: { worktree: string | null; activity: WorktreeActivity | undefined; knownSinceMs: number; nowMs: number }): SessionChecks {
  const { running, ended: over } = checksNow(before ?? { running: [], ended: [] }, steps.filter(({ step }) => step.tool === 'Bash'), sample, nowMs);
  const ended = withEnded(before?.ended ?? [], over);
  const newest = ended[0];
  const left = before?.running.find(({ key, cameAtMs }) => cameAtMs !== null && over.some((check) => check.key === key)) ?? before?.handingOver ?? null;
  const edits = new Map(before?.edits);
  const note = (file: string, atMs: number) => edits.set(file, Math.max(edits.get(file) ?? 0, atMs));
  for (const [file, atMs] of editsOf(steps, worktree)) note(file, atMs);
  // A check writes files itself, so Git's word counts only from its end.
  for (const { path, changedAt } of activity?.files ?? []) if (newest !== undefined && changedAt !== null && changedAt * 1000 > newest.endedAtMs) note(path, changedAt * 1000);
  return {
    running, ended,
    handingOver: left !== null && left.key === newest?.key ? left : null,
    edits: new Map([...edits].filter(([, atMs]) => newest === undefined || atMs >= newest.beganAtMs).sort((a, b) => b[1] - a[1]).slice(0, MOST_EDITS)),
    seenFromMs: before !== undefined && knownSinceMs <= before.seenToMs ? before.seenFromMs : knownSinceMs,
    seenToMs: nowMs,
  };
}

/** The record after one more reading. A session that is listed no more leaves it. O(steps + commands x steps). */
export function checksAfter(before: CheckRecord, { sessions, hands, worktrees, activity, sample, nowMs }: CheckReading): CheckRecord {
  const after = new Map<string, SessionChecks>();
  for (const session of sessions) {
    const pid = pidOfAgentKey(session.agent.key);
    const known = before.get(session.key);
    const own = [...hands.values()].filter((hand) => hand.pid === pid);
    if (own.length === 0 || pid === null || session.endedAtMs !== null) {
      if (known) after.set(session.key, known);
      continue;
    }
    const { ask, liftedBy, worktreeId } = session.agent;
    const steps = own.flatMap(({ subagent, steps: held }) => {
      // What it asks about has not begun.
      const asked = ask !== null && subagent === (liftedBy?.number ?? null) ? held.findLast((step) => step.endedAtMs === null) : undefined;
      return held.filter((step) => step !== asked).map((step) => ({ key: checkKeyOf(subagent, step), step }));
    });
    const load = sample?.read.status === 'read' ? sample.read.sessions[pid] : undefined;
    after.set(session.key, afterReading(known, steps, sample && load ? { atMs: sample.atMs, commands: load.commands, isWhole: load.cpuCores !== null } : null, {
      worktree: worktrees.find(({ id }) => id === worktreeId)?.path ?? null,
      activity: worktreeId === null ? undefined : activity.get(worktreeId),
      knownSinceMs: (own.find(({ subagent }) => subagent === null) ?? own[0]!).knownSinceMs,
      nowMs,
    }));
  }
  return after;
}

/** The record without what only the programs tell, for when they are read no more: nobody is said to wait then. */
export const withoutPrograms = (record: CheckRecord): CheckRecord =>
  new Map([...record].map(([key, checks]) => [key, { ...checks, handingOver: null, running: checks.running.map((check) => ({ ...check, ...NOT_SEEN })) }]));
