import type { AgentStanding, Moment, OpenAsk, TalkStanding, TalkView, TaskAsk } from '@/shared/contract/task-asks';
import type { RunningSubagent } from '@/shared/lib/work-status/signals/running-board';
import { LISTED_WITHIN_MS } from '@/widgets/work-monitor';

type RowAsk = Pick<OpenAsk, 'what' | 'askedAt'>;

/** What a task's row says, as the foot of its conversation does. */
export type RowStanding =
  /** `drewAtMs`: of an agent that only its terminal tells of, when it last drew there. */
  | { is: 'works'; drewAtMs?: number | null }
  /** `ask`: `null` where nothing but the terminal tells what is asked. `told`: the kind an agent other than Claude Code named. */
  | { is: 'waits'; ask: RowAsk | null; told?: WaitsFor; sinceMs?: number | null }
  | { is: 'done'; atMs: number }
  | { is: 'failed'; atMs: number | null }
  /** `atMs`: `null` where nobody saw when. */
  | { is: 'stopped'; atMs: number | null }
  /** It said that it is at its input line, with nothing to do. */
  | { is: 'rests' }
  /**
   * Nobody can say how it stands. `begins`: it tells of itself and has not yet, so it loads or asks whether to trust the
   * folder. `left`: its program ended without a word of how it went.
   */
  | { is: 'untold'; at: 'begins' | 'runs' | 'left' | 'leftAtOnce'; drewAtMs: number | null };

export type WaitsFor = 'leave' | 'answer' | 'signIn' | 'unsaid';

function standing(stands: TalkStanding, endedAt: Moment | null, ask: RowAsk | null): RowStanding | null {
  const atMs = endedAt === null ? null : Date.parse(endedAt);
  switch (stands) {
    case 'works': return { is: 'works' };
    case 'asks':
    case 'asks-elsewhere': return { is: 'waits', ask };
    case 'answered': return atMs === null ? null : { is: 'done', atMs };
    case 'failed': return { is: 'failed', atMs };
    case 'stopped': return { is: 'stopped', atMs };
    case 'no-turn':
    case 'unknown':
    case 'ended': return null;
  }
}

/** `null`: the conversation says no more than the row knows by itself. */
export const rowStandingOf = ({ stands, turns, asks }: Pick<TalkView, 'stands' | 'turns' | 'asks'>): RowStanding | null =>
  standing(stands, turns.at(-1)?.endedAt ?? null, asks[0] ?? null);

/** The same of a task whose conversation is not open. `null` where its agent was never heard. */
export function rowStandingApart(told: AgentStanding | undefined, asks: readonly TaskAsk[]): RowStanding | null {
  if (told?.hears !== 'yes') return null;
  return standing(told.stands, told.turnEndedAt, asks.find(({ terminal }) => terminal === told.terminal) ?? null);
}

/**
 * Whether its agent asks something after the answer it finished, as with a dialog of Claude Code's own, which no
 * conversation tells of. Its list says that it waits, came at `listedAtMs` and has said the same since: one from before
 * the answer, or one that still changes just after it, tells of the wait before.
 */
export const asksSinceDone = (stands: RowStanding | null, listedWaiting: boolean, listedAtMs: number, nowMs: number): boolean =>
  stands?.is === 'done' && listedWaiting && listedAtMs > stands.atMs && nowMs - stands.atMs > LISTED_WITHIN_MS;

/**
 * An agent that answered while its subagents go on has not done its work: each of their ends gives it a turn of its own.
 * The list that tells of them came at `listedAtMs`; one from before the answer still has those that led to it.
 */
export const withThoseAtWork = (stands: RowStanding | null, subagents: readonly Pick<RunningSubagent, 'activity'>[], listedAtMs: number): RowStanding | null =>
  stands?.is === 'done' && listedAtMs > stands.atMs && subagents.some(({ activity }) => activity !== 'quiet') ? { is: 'works' } : stands;

/** Whether what the agent said at `atMs` came while subagents that go on now were at work already, so that it is no end. */
export const isSaidMeanwhile = (atMs: number, subagents: readonly Pick<RunningSubagent, 'activity' | 'startedAtMs'>[]): boolean =>
  subagents.some(({ activity, startedAtMs }) => activity !== 'quiet' && startedAtMs !== null && startedAtMs < atMs);
