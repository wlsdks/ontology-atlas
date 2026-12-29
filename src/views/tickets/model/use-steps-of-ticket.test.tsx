import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { useAgentSessions } from '@/shared/lib/work-status/use-agent-sessions';
import { useStepTrail } from '@/shared/lib/work-status/use-step-trail';

import { useStepsOfTicket } from './use-steps-of-ticket';

vi.mock('@/shared/lib/work-status/use-agent-sessions', () => ({ useAgentSessions: vi.fn() }));
vi.mock('@/shared/lib/work-status/use-step-trail', () => ({ useStepTrail: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ setStepsRead: vi.fn(async () => undefined) }));

const step = { seq: 0, tool: 'Bash', line: { words: ['ls'], description: null, scriptLines: null, kind: null }, startedAtMs: 1, endedAtMs: null, failed: false };

beforeEach(() => {
  vi.mocked(useAgentSessions).mockReturnValue({ rows: [{ pid: 7, worktreeId: 'pay', state: 'working' }], inTasks: [], status: 'read', readAtMs: 1 } as never);
  vi.mocked(useStepTrail).mockReturnValue({ status: 'read', hands: new Map([['7:0', { pid: 7, subagent: null, knownSinceMs: 0, steps: [step] }]]) } as never);
});

const place = { repositoryPath: '/code/shop', worktree: 'pay' };

it('asks for the sessions by the top of the repository, which is not the folder of the map', () => {
  const { result } = renderHook(() => useStepsOfTicket(place, true));
  expect(vi.mocked(useAgentSessions).mock.lastCall?.[0]).toBe('/code/shop');
  expect(vi.mocked(useStepTrail).mock.lastCall?.[0]).toBe('/code/shop');
  expect(result.current.steps.map(({ step: { tool } }) => tool)).toEqual(['Bash']);
});

it('asks for nothing while no agent works there, or where Git lists the worktree no more', () => {
  for (const [at, isAsked] of [[place, false], [null, true]] as const) {
    const { result } = renderHook(() => useStepsOfTicket(at, isAsked));
    expect(vi.mocked(useAgentSessions).mock.lastCall?.[0]).toBeNull();
    expect(vi.mocked(useStepTrail).mock.lastCall?.[0]).toBeNull();
    expect(result.current.told).toBe('not-told');
  }
});
