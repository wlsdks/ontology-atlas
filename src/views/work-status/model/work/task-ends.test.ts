import { expect, it, vi } from 'vitest';

import type { TaskEnd } from '@/shared/contract/task-asks';

import { createTaskEnds } from './task-ends';

const endOf = (id: string, settled: TaskEnd['came']['settled'] = 'not'): TaskEnd => ({ task: 'task', report: 'yes', checks: null, came: { id, at: '2026-12-26T10:00:00.000Z', how: { kind: 'at-rest', stillRuns: 'nothing' }, told: { kind: 'nothing' }, settled, since: 'nothing', lastEnded: null } });
const answer = (...ends: TaskEnd[]) => ({ kind: 'ok' as const, value: { ends } });
const settledOf = (ends: ReturnType<typeof createTaskEnds>) => ends.read().get('task')!.came.settled;

it('asks once more for what is wanted while it asks, and no oftener', async () => {
  const ask = vi.fn(async () => answer(endOf('one')));
  const ends = createTaskEnds({ ask, settle: async () => true });
  void ends.want();
  void ends.want();
  void ends.want();
  await vi.waitFor(() => expect(ends.read().size).toBe(1));
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
});

it('keeps what was read through an answer the disk gave before, and settles no newer end with it', async () => {
  const told = { end: endOf('one') };
  const settle = vi.fn(async () => true);
  const ends = createTaskEnds({ ask: async () => answer(told.end), settle });
  await ends.want();
  await ends.settle('task', 'one', 'read');
  expect(settle).toHaveBeenCalledWith('task', 'one', 'read');
  await ends.want();
  expect(settledOf(ends)).toBe('read');
  told.end = endOf('two');
  await ends.want();
  expect(settledOf(ends)).toBe('not');
  await ends.settle('task', 'one', 'put-away');
  expect(settledOf(ends)).toBe('not');
});

it('is unread again where the disk did not take it', async () => {
  const ends = createTaskEnds({ ask: async () => answer(endOf('one')), settle: async () => false });
  await ends.want();
  await ends.settle('task', 'one', 'put-away');
  expect(settledOf(ends)).toBe('not');
});

it('keeps the last answer where one fails', async () => {
  const ask = vi.fn().mockResolvedValueOnce(answer(endOf('one'))).mockResolvedValue({ kind: 'failed', failure: { code: 'atlas-defect', class: 'defect', retry: { kind: 'never' } } });
  const ends = createTaskEnds({ ask, settle: async () => true });
  await ends.want();
  await ends.want();
  expect(ends.read().size).toBe(1);
});
