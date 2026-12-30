import type { FailedBy, OpenAsk, TalkTurn, TalkView } from '@/shared/contract/task-asks';

import { aboutStep, type StepLine } from './talk-rows';

/** What a person can do something about, by what they would do. */
export type FailureHelp = 'usageLimit' | 'signIn' | 'payment' | 'tooLong';

/** What stands at the foot of a conversation. `null`: nobody knows, and nothing is drawn. */
export type TalkSeat =
  | { is: 'step'; about: string; startedAtMs: number | null; more: number }
  /** `silentSince`: nothing was heard for long, since this time. */
  | { is: 'works'; silentSince: string | null }
  | { is: 'answered'; at: string; tookMs: number | null; files: number; lines: { added: number; removed: number } | null }
  /** Only the terminal can answer it. */
  | { is: 'asksThere'; ask: OpenAsk | null }
  | { is: 'stopped' }
  | { is: 'failed'; at: string | null; help: FailureHelp | null }
  | null;

const HELP_OF: Record<FailedBy, FailureHelp | null> = {
  'rate-limit': 'usageLimit',
  'sign-in': 'signIn',
  'cloud-sign-in': 'signIn',
  billing: 'payment',
  'account-on-hold': 'payment',
  'too-long': 'tooLong',
  'not-allowed': null,
  request: null,
  'no-such-model': null,
  server: null,
  unknown: null,
};

const timeOf = (moment: string | null): number | null => (moment === null ? null : Date.parse(moment));

/** The one that has run longest stands for them all; one whose start nobody heard comes last. */
function runningSeat(running: readonly StepLine[]): TalkSeat {
  const startOf = ({ body }: StepLine) => timeOf(body.startedAt) ?? Infinity;
  const longest = running.reduce((one, other) => (startOf(other) < startOf(one) ? other : one));
  return { is: 'step', about: aboutStep(longest.body.step), startedAtMs: timeOf(longest.body.startedAt), more: running.length - 1 };
}

function answeredSeat(turn: TalkTurn | undefined): TalkSeat {
  if (turn === undefined || turn.endedAt === null) return null;
  const from = timeOf(turn.askedAt);
  const isCounted = turn.uncounted === 0 && turn.added + turn.removed > 0;
  return { is: 'answered', at: turn.endedAt, tookMs: from === null ? null : Math.max(0, Date.parse(turn.endedAt) - from), files: turn.files, lines: isCounted ? { added: turn.added, removed: turn.removed } : null };
}

export function seatOf({ stands, lines, turns, asks, lastHeardAt }: TalkView, { nowMs, silentAfterMs }: { nowMs: number; silentAfterMs: number }): TalkSeat {
  const last = turns.at(-1);
  switch (stands) {
    case 'asks':
    case 'asks-elsewhere': return { is: 'asksThere', ask: asks[0] ?? null };
    case 'works': {
      const running = lines.flatMap(({ body, ...line }): StepLine[] => (body.kind === 'step' && body.state === 'runs' ? [{ ...line, body }] : []));
      if (running.length > 0) return runningSeat(running);
      const heardAtMs = timeOf(lastHeardAt);
      return { is: 'works', silentSince: heardAtMs !== null && nowMs - heardAtMs >= silentAfterMs ? lastHeardAt : null };
    }
    case 'answered': return answeredSeat(last);
    case 'stopped': return { is: 'stopped' };
    case 'failed': return { is: 'failed', at: last?.endedAt ?? null, help: last?.ended?.kind === 'failed' ? HELP_OF[last.ended.by] : null };
    case 'no-turn':
    case 'unknown':
    case 'ended': return null;
  }
}

/** The turn that failed as the account of Claude Code is no longer signed in, by its id. A cloud's own sign-in is not made in the terminal. */
export function lapsedSignInOf(talk: Pick<TalkView, 'stands' | 'turns'> | null): string | null {
  const last = talk?.stands === 'failed' ? talk.turns.at(-1) : undefined;
  return last?.ended?.kind === 'failed' && last.ended.by === 'sign-in' ? last.id : null;
}

/** When a page that shows `seat` next has to draw it again though nothing was heard. */
export const silentFrom = ({ stands, lastHeardAt }: Pick<TalkView, 'stands' | 'lastHeardAt'>, silentAfterMs: number): number | null =>
  stands === 'works' && lastHeardAt !== null ? Date.parse(lastHeardAt) + silentAfterMs : null;
