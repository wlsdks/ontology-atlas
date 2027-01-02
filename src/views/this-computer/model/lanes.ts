import type { StepKind } from '@/shared/lib/work-status/tauri-work-status';
import type { MonitorSession } from '@/widgets/work-monitor';

import type { CommitMade } from './commits';
import type { TimeWindow } from './record';
import { failedAtOf, isCommand, type SessionStep } from './steps';

/** Fifteen minutes of one session on the time axis of the chart over it. */

const BLOCK_AT_LEAST_MS = 20_000;
const USE_STEP_MS = 20_000;
/** Between two signs of life this close the session was at work. */
const JOINED_WITHIN_MS = 120_000;
/** A sign of life older than this no longer says that the session works. */
const SIGN_HOLDS_MS = 60_000;
/** Commits this close share one mark. */
const COMMITS_TOGETHER_MS = 40_000;

export interface Block extends TimeWindow {
  key: string;
  kind: StepKind;
  /** The part in which a check waited for its turn. */
  isWait: boolean;
  /** One block of a command names it: what ran, or the wait that goes on. */
  isNamed: boolean;
}

export interface CommitMark {
  atMs: number;
  count: number;
}

export interface Lane {
  signs: readonly TimeWindow[];
  /** Commands of 20 s or more that are a test, a build or the like; no two at one time. */
  blocks: readonly Block[];
  commits: readonly CommitMark[];
  /** When each command that failed ended. */
  failures: readonly number[];
  waits: TimeWindow | null;
}

const inside = ({ fromMs, toMs }: TimeWindow, of: TimeWindow): TimeWindow | null => (of.toMs < fromMs || of.fromMs > toMs ? null : { fromMs: Math.max(fromMs, of.fromMs), toMs: Math.min(toMs, of.toMs) });

function joined(stretches: readonly TimeWindow[]): TimeWindow[] {
  const signs: TimeWindow[] = [];
  for (const each of stretches.toSorted((a, b) => a.fromMs - b.fromMs)) {
    const last = signs.at(-1);
    if (last && each.fromMs - last.toMs <= JOINED_WITHIN_MS) last.toMs = Math.max(last.toMs, each.toMs);
    else signs.push({ ...each });
  }
  return signs;
}

/** The longest stands where several ran at one time. */
function blocksOf(steps: readonly SessionStep[], window: TimeWindow): Block[] {
  const ran = steps.flatMap((each): Block[] => {
    const { step: { line: { kind }, seq }, subagent, going } = each;
    if (kind === null || going === null || !isCommand(each)) return [];
    const toMs = going.is === 'over' ? going.atMs : window.toMs;
    const beganAtMs = going.is === 'over' ? going.beganAtMs : going.is === 'runs' ? going.sinceMs : toMs;
    const waitedFromMs = going.is === 'waits' ? going.sinceMs : going.is === 'over' ? beganAtMs - going.waitedMs : (going.waitedFromMs ?? beganAtMs);
    if (toMs - waitedFromMs < BLOCK_AT_LEAST_MS) return [];
    const key = `${subagent ?? 0}:${seq}`;
    const waited = beganAtMs > waitedFromMs ? inside(window, { fromMs: waitedFromMs, toMs: beganAtMs }) : null;
    const ran = going.is === 'waits' ? null : inside(window, { fromMs: beganAtMs, toMs });
    return [
      ...(waited ? [{ ...waited, key: `${key}:waited`, kind, isWait: true, isNamed: ran === null }] : []),
      ...(ran ? [{ ...ran, key, kind, isWait: false, isNamed: true }] : []),
    ];
  });
  const kept: Block[] = [];
  for (const block of ran.sort((a, b) => b.toMs - b.fromMs - (a.toMs - a.fromMs))) {
    if (kept.every(({ fromMs, toMs }) => block.toMs <= fromMs || block.fromMs >= toMs)) kept.push(block);
  }
  return kept.sort((a, b) => a.fromMs - b.fromMs);
}

/** `steps` are the session's own. O(steps log steps + tool uses). */
export function laneOf(session: MonitorSession, steps: readonly SessionStep[], commits: readonly CommitMade[], window: TimeWindow): Lane {
  const { agent, endedAtMs } = session;
  const stretches = [
    // Only a command is known to run until it ends; any other step without an end may as well hang.
    ...steps.map(({ step, asked, overAtMs }) => ({ fromMs: step.startedAtMs, toMs: overAtMs ?? (step.tool === 'Bash' && !asked ? window.toMs : step.startedAtMs) })),
    ...session.toolUsesPer20s.map(({ atMs }) => ({ fromMs: atMs, toMs: atMs + USE_STEP_MS })),
  ];
  const lastMs = agent.lastSignAtMs;
  if (endedAtMs === null && lastMs !== null) stretches.push({ fromMs: Math.min(lastMs, window.toMs), toMs: window.toMs - lastMs <= SIGN_HOLDS_MS ? window.toMs : lastMs });
  const marks: CommitMark[] = [];
  for (const { atMs } of commits) {
    const last = marks.at(-1);
    if (last && atMs - last.atMs <= COMMITS_TOGETHER_MS) last.count += 1;
    else marks.push({ atMs, count: 1 });
  }
  return {
    signs: joined(stretches).flatMap(sign => inside(window, sign) ?? []),
    blocks: blocksOf(steps, window),
    commits: marks,
    failures: steps.flatMap(each => (hasFailedIn(each, window) ? [failedAtOf(each)!] : [])).sort((a, b) => a - b),
    waits: agent.ask?.sinceMs == null ? null : inside(window, { fromMs: agent.ask.sinceMs, toMs: window.toMs }),
  };
}

export const hasFailedIn = (each: SessionStep, { fromMs, toMs }: TimeWindow): boolean => {
  const atMs = failedAtOf(each);
  return atMs !== null && atMs >= fromMs && atMs <= toMs;
};
