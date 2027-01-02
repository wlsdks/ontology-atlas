import { expect, it } from 'vitest';

import type { DidMeanwhile } from '@/shared/contract/task-asks';

import { inNeed, meanwhileNow, type LiveTask, type MeanwhileNow } from './meanwhile-now';

const AT = '2027-01-02T15:02:00.000Z';
const atMs = Date.parse(AT);
const ASKS: DidMeanwhile = { kind: 'asks', askedAt: AT, screen: [] };
const live = (patch: Partial<LiveTask> = {}): LiveTask => ({ stands: null, isWaiting: false, isOver: false, ...patch });

it('tells what it did until it is known to do something else', () => {
  expect(meanwhileNow(ASKS, live())).toEqual({ is: 'waits', atMs });
  expect(meanwhileNow(ASKS, live({ stands: { is: 'waits', ask: null } }))).toEqual({ is: 'waits', atMs });
  expect(meanwhileNow(ASKS, live({ stands: { is: 'works' } }))).toEqual({ is: 'works' });
  expect(meanwhileNow(ASKS, live({ stands: { is: 'done', atMs: 7 } }))).toEqual({ is: 'finished', atMs: 7 });
  expect(meanwhileNow({ kind: 'works' }, live({ isWaiting: true }))).toEqual({ is: 'waits', atMs: null });
  expect(meanwhileNow({ kind: 'failed', at: AT }, live({ isOver: true }))).toEqual({ is: 'failed', atMs });
  expect(meanwhileNow({ kind: 'works' }, live({ isOver: true }))).toEqual({ is: 'left' });
});

it('puts who needs the person first, the one that waits for longer before the other', () => {
  const all: MeanwhileNow[] = [{ is: 'works' }, { is: 'finished', atMs: 1 }, { is: 'waits', atMs: 9 }, { is: 'failed', atMs: 1 }, { is: 'waits', atMs: 2 }];
  expect(all.sort(inNeed)).toEqual([{ is: 'waits', atMs: 2 }, { is: 'waits', atMs: 9 }, { is: 'failed', atMs: 1 }, { is: 'finished', atMs: 1 }, { is: 'works' }]);
});
