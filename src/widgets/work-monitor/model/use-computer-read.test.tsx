import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { invokeOf, type AnswerOf } from '@/tests/helpers/fake-operations';

import { useComputerFolder, useNamedMonitor } from './use-computer-read';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true, Channel: class {} }));
vi.mock('./use-work-repository', () => ({ useWorkRepository: () => ({ root: '/repo/part', isRootKnown: true, vaultRoot: null, bound: { root: '/repo/part' }, readAttempt: 0, choose: async () => undefined }) }));
vi.mock('@tanstack/react-router', async original => ({ ...(await original<object>()), useNavigate: () => () => undefined, useRouter: () => ({}) }));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));

const SAMPLE: LoadRead = {
  status: 'read', sessions: {}, ports: null, outsidePrograms: null, weights: [],
  mac: { memoryUsedBytes: 1, memoryTotalBytes: 2, pressure: 'normal', cpuCores: 1, coreCount: 2, gpuPercent: null, loadAverage1: null },
};
type Worktrees = AnswerOf<'work_status_read'>;
const go = { openTab: () => undefined, select: () => undefined, nameTask: () => undefined, step: () => undefined };
const settle = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await new Promise(resolve => { setTimeout(resolve, 0); }); });

it('reads the computer as soon as the folder is known, while the worktrees are still being read', async () => {
  const order: string[] = [];
  let answerWorktrees: (worktrees: Worktrees) => void = () => undefined;
  native.invoke.mockImplementation(invokeOf({
    work_status_fingerprint: () => 'digest',
    work_status_read: () => new Promise<Worktrees>(resolve => { answerWorktrees = resolve; }),
    work_status_agent_sessions: () => ({ status: 'read', readSerial: 1, rows: [], inTasks: [], atRest: 0 }) as unknown as AnswerOf<'work_status_agent_sessions'>,
    work_status_load: ({ repositoryPath }) => {
      order.push(`load of ${repositoryPath}`);
      return SAMPLE;
    },
  }, command => (command === 'started_work_list' ? { is: 'read', works: [] } : null)));
  const { result } = renderHook(() => useNamedMonitor({ ...useComputerFolder().read, search: {}, go }));
  await settle();
  expect(order).toEqual(['load of /repo/part']);
  expect(result.current.load.sample).toEqual(SAMPLE);
  expect(result.current.reading, 'no session is said to be missing yet').toBe(true);

  order.push('worktrees');
  answerWorktrees({ status: 'ready', root: '/repo', repository: 'repo', baseBranch: 'main', worktrees: [], agentProcessesRead: { kind: 'known' }, loadRead: { kind: 'known' } } as unknown as Worktrees);
  await settle();
  expect(order.slice(0, 2)).toEqual(['load of /repo/part', 'worktrees']);
  expect(result.current.reading).toBe(false);
});
