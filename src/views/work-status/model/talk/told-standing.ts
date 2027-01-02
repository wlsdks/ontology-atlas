import type { StartedTask, ToldByAgent } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, runsAgent } from '@/widgets/work-monitor';

import type { RowStanding, WaitsFor } from './row-standing';

/** An agent at work draws its clock or its steps all the while, so one that draws nothing this long may be over. */
const DRAWS_WITHIN_MS = 60_000;
/** A program that lacks something of the computer says so and leaves within a second. */
const LEFT_AT_ONCE_MS = 20_000;
/** So long it may load or ask whether to trust the folder, before its silence says that it does not tell. */
const BEGINS_WITHIN_MS = 20_000;

const WAITS: Partial<Record<NonNullable<ToldByAgent['state']>, WaitsFor>> = { waitsForLeave: 'leave', waitsForAnswer: 'answer', waitsForSignIn: 'signIn', waits: 'unsaid' };

/** Whether its row tells of the agent it was given to, and not of a Claude Code that runs in its folder. */
export const isOfOtherAgent = (task: StartedTask, runsElsewhere: boolean): boolean => task.otherAgent !== null && (!runsElsewhere || agentTerminalOf(task)?.told != null);

/**
 * How an agent other than Claude Code stands, by what it told its terminal. Where it told nothing, or is known to
 * forget to tell of its end and went still, nobody can say. `null` of Claude Code, and where no agent was opened.
 */
export function toldStanding(task: StartedTask, nowMs: number): RowStanding | null {
  const terminal = agentTerminalOf(task);
  if (task.otherAgent === null || !terminal?.told) return null;
  const { state, since, drewAt } = terminal.told;
  const openedAt = task.otherAgent.opened?.at ?? task.startedAt;
  const untold = (at: 'begins' | 'runs' | 'left' | 'leftAtOnce'): RowStanding => ({ is: 'untold', at, drewAtMs: drewAt });
  if (terminal.agent?.is === 'notFound') return untold('leftAtOnce');
  if (state === 'done' && since !== null) return { is: 'done', atMs: since };
  if (state === 'failed') return { is: 'failed', atMs: since };
  if (!runsAgent(terminal)) return untold(task.unsent !== null && (drewAt ?? openedAt) - openedAt < LEFT_AT_ONCE_MS ? 'leftAtOnce' : 'left');
  switch (state) {
    case null: return untold(task.otherAgent.tellsByItself || nowMs - openedAt < BEGINS_WITHIN_MS ? 'begins' : 'runs');
    case 'idle': case 'done': return { is: 'rests' };
    case 'working': return !task.otherAgent.tellsByItself && drewAt !== null && nowMs - drewAt > DRAWS_WITHIN_MS ? untold('runs') : { is: 'works', drewAtMs: drewAt };
    default: return { is: 'waits', ask: null, told: WAITS[state] ?? 'unsaid', sinceMs: since };
  }
}
