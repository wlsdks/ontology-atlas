import { expect, it } from 'vitest';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { asksAfter } from './use-task-asks';

const ask = (id: string, task = 'task'): TaskAsk => ({ id, task, terminal: `terminal of ${task}`, askedAt: null, elsewhere: null, what: { kind: 'plan', plan: `plan of ${id}` } });

it('holds the requests that came and neither went nor ended with their terminal', () => {
  const told = [{ asks: [ask('a')], standings: [] }, { kind: 'came', ask: ask('b', 'other') } as const, { kind: 'came', ask: ask('c') } as const, { kind: 'went', id: 'a' } as const, { kind: 'left', terminal: 'terminal of other' } as const];
  expect(told.reduce(asksAfter, []).map(({ id }) => id)).toEqual(['c']);
  expect(asksAfter([ask('c')], { asks: [], standings: [] })).toEqual([]);
});
