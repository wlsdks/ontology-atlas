import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { lateAfter } from '@/tests/helpers/late-read';
import type { ForYouAskRow } from './for-you-row';
import { useSessionRows } from './use-for-you-sources';
import { useWholeCommands } from './use-whole-commands';

const native = vi.hoisted(() => ({ readWorkStatus: vi.fn(), readAgentSessions: vi.fn(), setAgentSessionsRead: vi.fn(), setSessionNamesRead: vi.fn(), readCommandLine: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', () => native);

const BOARD = { status: 'ready', root: '/repo', whole: true, worktrees: [{ id: 'feat-a', branch: 'feat/a', path: '/repo/a' }] };
const WAITING = { status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'waitingApproval' }] };
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  native.readWorkStatus.mockReset().mockResolvedValue(BOARD);
  native.readAgentSessions.mockReset().mockResolvedValue(WAITING);
  native.setAgentSessionsRead.mockReset().mockResolvedValue(undefined);
  native.setSessionNamesRead.mockReset().mockResolvedValue(undefined);
  native.readCommandLine.mockReset().mockResolvedValue({ whole: true });
});
afterEach(() => vi.useRealTimers());

it('says the sessions were not read while the board is late, and shows who waits once it is read', async () => {
  native.readWorkStatus.mockImplementationOnce(lateAfter(30_000));
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(30_000);
  expect(result.current).toEqual({ read: { status: 'failed' }, working: null });
  await settle(61_000);
  expect(result.current.read).toMatchObject({ status: 'ready', rows: [{ kind: 'session', worktree: expect.anything() }] });
});

it('keeps the sessions it shows when a later list is late', async () => {
  const { result } = renderHook(() => useSessionRows('/repo'));
  await settle(0);
  const shown = result.current.read;
  expect(shown).toMatchObject({ status: 'ready' });
  native.readAgentSessions.mockImplementation(lateAfter(15_000));
  await settle(20_000);
  expect(result.current.read).toEqual(shown);
});

it('still reads a command whose first read was late, and never sends the person elsewhere for it', async () => {
  native.readCommandLine.mockImplementationOnce(lateAfter(5000));
  const rows = [{ command: 'git push' }] as unknown as ForYouAskRow[];
  const { result } = renderHook(() => useWholeCommands(rows));
  await settle(5000);
  expect(result.current.get('git push')).toBeUndefined();
  await settle(5000);
  expect(result.current.get('git push')).toBe(true);
});
