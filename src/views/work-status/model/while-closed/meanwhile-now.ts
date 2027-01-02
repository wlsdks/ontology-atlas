import type { DidMeanwhile } from '@/shared/contract/task-asks';

import type { RowStanding } from '../talk/row-standing';

/** How a task that went on without Atlas stands now. `atMs`: `null` where nobody saw when. */
export type MeanwhileNow = { is: 'waits' | 'failed' | 'stopped' | 'finished'; atMs: number | null } | { is: 'works' | 'left' };

export interface LiveTask {
  stands: RowStanding | null;
  /** By any account: its conversation, its question or the list of sessions. */
  isWaiting: boolean;
  /** No agent runs in it any more. */
  isOver: boolean;
}

const msOf = (at: string | null) => (at === null ? null : Date.parse(at));

/** What it did while Atlas was closed, until it is known to do something else. */
export function meanwhileNow(did: DidMeanwhile, { stands, isWaiting, isOver }: LiveTask): MeanwhileNow {
  if (isOver) return did.kind === 'finished' || did.kind === 'failed' ? { is: did.kind, atMs: msOf(did.at) } : { is: 'left' };
  if (isWaiting || stands?.is === 'waits') {
    const askedAtMs = stands?.is === 'waits' ? msOf(stands.ask?.askedAt ?? null) : null;
    return { is: 'waits', atMs: askedAtMs ?? (did.kind === 'asks' ? msOf(did.askedAt) : null) };
  }
  switch (stands?.is) {
    case 'works': return { is: 'works' };
    case 'done': return { is: 'finished', atMs: stands.atMs };
    case 'failed':
    case 'stopped': return { is: stands.is, atMs: stands.atMs };
    case undefined:
  }
  switch (did.kind) {
    case 'asks': return { is: 'waits', atMs: msOf(did.askedAt) };
    case 'failed':
    case 'finished': return { is: did.kind, atMs: msOf(did.at) };
    case 'works': return { is: 'works' };
    case 'left': return { is: 'left' };
    case 'rested': return { is: 'stopped', atMs: null };
  }
}

const FIRST: readonly MeanwhileNow['is'][] = ['waits', 'failed', 'stopped', 'left', 'finished', 'works'];

/** Who needs the person first; of two alike the one that stands so for longer. */
export function inNeed(one: MeanwhileNow, other: MeanwhileNow): number {
  const atMs = (now: MeanwhileNow) => ('atMs' in now ? (now.atMs ?? 0) : 0);
  return FIRST.indexOf(one.is) - FIRST.indexOf(other.is) || atMs(one) - atMs(other);
}
