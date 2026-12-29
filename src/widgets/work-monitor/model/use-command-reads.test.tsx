import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import type { CommandLineRead } from '@/shared/contract/work-status';
import { useCommandReads } from './use-command-reads';

const native = vi.hoisted(() => ({ readCommandLine: vi.fn<ReadOf<'work_status_command_line'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const COMMANDS = ['git push'];
const READ: CommandLineRead = { line: { words: ['git', 'push'], full: 'git push', description: null, scriptLines: null, kind: null }, push: null, whole: true };
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  native.readCommandLine.mockReset().mockResolvedValue(READ);
});
afterEach(() => vi.useRealTimers());

it.each([
  ['late', lateAfter(5000, 1000)],
  ['refused', () => Promise.reject(new Error('ipc closed'))],
])('asks again for a waiting command whose read was %s, so its card gets Allow and Deny', async (_why, answer) => {
  native.readCommandLine.mockImplementationOnce(answer);
  const { result } = renderHook(() => useCommandReads(COMMANDS, true));
  await settle(10_000);
  expect(result.current.get('git push')).toBe(READ);
  expect(native.readCommandLine).toHaveBeenCalledTimes(2);
});

it('asks no more for a command that waits no longer', async () => {
  native.readCommandLine.mockImplementation(lateAfter(5000, 1000));
  const { rerender } = renderHook(({ commands }: { commands: string[] }) => useCommandReads(commands, true), { initialProps: { commands: COMMANDS } });
  await settle(1000);
  rerender({ commands: [] });
  await settle(60_000);
  expect(native.readCommandLine).toHaveBeenCalledTimes(1);
});
