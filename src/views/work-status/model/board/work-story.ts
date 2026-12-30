import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import type { TrailStep } from '@/shared/contract/work-status';

import type { BoardLine } from './board-lines';
import { doesOf, type StepDoes } from './step-does';

export type StoryEvent =
  | { is: 'commit'; atMs: number; subject: string; hash: string }
  /** `times`: as often in a row, with nothing else told between. */
  | { is: 'tested' | 'built'; atMs: number; hasFailed: boolean; times: number }
  | { is: 'pushed'; atMs: number }
  | { is: 'handedOn'; atMs: number; task: string | null }
  | { is: 'answered' | 'started'; atMs: number }
  /** `step`: the newest of those alike in a row; `others`: how many other files or commands they were about. */
  | { is: 'did'; does: StepDoes; atMs: number; step: TrailStep; others: number };

/** With fewer things told than this, the last steps are told too. */
const FEW_EVENTS = 4;
const MOST_STEPS = 4;

const LIVE = new Set(['asks', 'failed', 'works']);
const isPush = ({ line: { words } }: TrailStep) => words[0] === 'git' && words.includes('push') && !words.includes('--dry-run');

function toldStep(step: TrailStep): StoryEvent | null {
  if (step.endedAtMs === null) return null;
  const at = { atMs: step.endedAtMs };
  if (isPush(step)) return step.failed ? null : { is: 'pushed', ...at };
  const does = doesOf({ tool: step.tool, line: { ...step.line, full: null } });
  if (does === 'tests') return { is: 'tested', hasFailed: step.failed, times: 1, ...at };
  return does === 'builds' && step.line.kind !== 'install' && step.line.kind !== 'preview' ? { is: 'built', hasFailed: step.failed, times: 1, ...at } : null;
}

/** The last steps nothing else tells of, those of one kind in a row as one. */
function lastSteps(steps: readonly TrailStep[], shownFromMs: number | null): StoryEvent[] {
  const runs: { does: StepDoes; step: TrailStep; endedAtMs: number; about: Set<string> }[] = [];
  let isBroken = false;
  for (const step of steps.toSorted((a, b) => b.seq - a.seq)) {
    if (step.endedAtMs === null || step.startedAtMs === shownFromMs) continue;
    if (isPush(step) || toldStep(step) !== null) {
      isBroken = true;
      continue;
    }
    const does = doesOf({ tool: step.tool, line: { ...step.line, full: null } });
    const newer = runs.at(-1);
    const about = step.line.words.join(' ');
    if (newer?.does === does && !isBroken) newer.about.add(about);
    else if (runs.length === MOST_STEPS) break;
    else runs.push({ does, step, endedAtMs: step.endedAtMs, about: new Set([about]) });
    isBroken = false;
  }
  return runs.map(({ does, step, endedAtMs, about }) => ({ is: 'did', does, atMs: endedAtMs, step, others: about.size - 1 }));
}

/**
 * What happened in a line's work, the newest first: its commits, how it began, and of the last 15 minutes, whose
 * steps are read, the tests, builds and pushes; where that is little, its last steps but the one that began at
 * `shownFromMs`, which stands above. Commits of the branch from before the agent came are its
 * worktree's all the same. O(events log events).
 */
export function workStoryOf({ agent, now, group }: BoardLine, activity: WorktreeActivity | undefined, steps: readonly TrailStep[], shownFromMs: number | null = null): StoryEvent[] {
  const row = agent?.row ?? null;
  const running = row?.session?.agent ?? null;
  const startedAtMs = row?.kind === 'task' ? row.task.startedAt : (running?.startedAtMs ?? null);
  const answeredAtMs = now.is !== 'waits' && group !== 'works' ? (running?.answeredAtMs ?? null) : null;
  const events: StoryEvent[] = [
    ...(activity && !activity.onBase ? (activity.commits ?? []) : []).flatMap(({ at, subject, hash }): StoryEvent[] => (at === null ? [] : [{ is: 'commit', atMs: at * 1000, subject, hash }])),
    ...steps.flatMap((step) => toldStep(step) ?? []),
    ...(running?.allSubagents ?? []).flatMap(({ startedAtMs: atMs, task }): StoryEvent[] => (atMs === null ? [] : [{ is: 'handedOn', atMs, task }])),
    ...(answeredAtMs === null ? [] : [{ is: 'answered' as const, atMs: answeredAtMs }]),
    ...(startedAtMs === null ? [] : [{ is: 'started' as const, atMs: startedAtMs }]),
  ];
  const told: StoryEvent[] = [];
  for (const event of events.sort((a, b) => b.atMs - a.atMs)) {
    const newer = told.at(-1);
    const isSame = newer !== undefined && 'hasFailed' in newer && 'hasFailed' in event && newer.is === event.is && newer.hasFailed === event.hasFailed;
    if (isSame) told[told.length - 1] = { ...newer, times: newer.times + 1 };
    else told.push(event);
  }
  return told.length < FEW_EVENTS && LIVE.has(group) ? [...told, ...lastSteps(steps, shownFromMs)].sort((a, b) => b.atMs - a.atMs) : told;
}
