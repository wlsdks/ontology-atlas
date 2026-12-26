import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { endOf } from './came/came.fixture';
import { useTaskEnds } from './use-task-ends';

const link = vi.hoisted(() => ({ startedWorkEnds: vi.fn(), settleTaskEnd: vi.fn() }));
vi.mock('@/shared/lib/started-work/tauri-started-work-link', () => link);

const standing = (patch: Partial<AgentStanding>): AgentStanding => ({ task: startedTask.id, terminal: 'terminal', hears: 'yes', stands: 'works', turnEndedAt: null, ...patch });

it('asks as the list of tasks and the state of an agent change, and at nothing else', async () => {
  link.startedWorkEnds.mockResolvedValue({ kind: 'ok', value: { ends: [endOf()] } });
  const { result, rerender } = renderHook(({ tasks, stands }) => useTaskEnds(tasks, { terminal: stands }), { initialProps: { tasks: [] as (typeof startedTask)[], stands: standing({}) } });
  const askedAfter = async (props: Parameters<typeof rerender>[0]) => {
    link.startedWorkEnds.mockClear();
    await act(async () => rerender(props));
    return link.startedWorkEnds.mock.calls.length;
  };
  expect(link.startedWorkEnds).not.toHaveBeenCalled();
  expect(await askedAfter({ tasks: [startedTask], stands: standing({}) })).toBe(1);
  expect(result.current.ends.get('task')?.came.id).toBe('end-1');
  expect(await askedAfter({ tasks: [{ ...startedTask }], stands: standing({}) })).toBe(0);
  const rested = standing({ stands: 'answered', turnEndedAt: '2026-12-26T10:00:00.000Z' });
  expect(await askedAfter({ tasks: [startedTask], stands: rested })).toBe(1);
  expect(await askedAfter({ tasks: [startedTask], stands: { ...rested, turnEndedAt: '2026-12-26T10:01:00.000Z' } })).toBe(1);
});
