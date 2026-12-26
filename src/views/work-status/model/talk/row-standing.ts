import type { OpenAsk, TalkView } from '@/shared/contract/task-asks';

/** What the row of the open task says, as the foot of its conversation does. */
export type RowStanding =
  /** `ask`: `null` where nothing but the terminal tells what is asked. */
  | { is: 'waits'; ask: OpenAsk | null }
  | { is: 'done'; atMs: number }
  | { is: 'failed'; atMs: number | null }
  | { is: 'stopped' };

/** `null`: the conversation says no more than the row knows by itself. */
export function rowStandingOf({ stands, turns, asks }: Pick<TalkView, 'stands' | 'turns' | 'asks'>): RowStanding | null {
  const endedAt = turns.at(-1)?.endedAt ?? null;
  const atMs = endedAt === null ? null : Date.parse(endedAt);
  switch (stands) {
    case 'asks':
    case 'asks-elsewhere': return { is: 'waits', ask: asks[0] ?? null };
    case 'answered': return atMs === null ? null : { is: 'done', atMs };
    case 'failed': return { is: 'failed', atMs };
    case 'stopped': return { is: 'stopped' };
    case 'works':
    case 'no-turn':
    case 'unknown':
    case 'ended': return null;
  }
}
