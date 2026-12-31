import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { Monitor, WorkRow } from '@/widgets/work-monitor';

import { useTasksThatRun } from './use-tasks-that-run';

const terminalRunsProgram = vi.hoisted(() => vi.fn<(id: string) => Promise<boolean | null>>());
vi.mock('@/shared/lib/terminal-host/tauri-terminal-link', () => ({ terminalRunsProgram }));

const shell = { ...startedTask.terminals[0]!, id: 'shell', isRunning: true, kind: 'shell' as const, agent: null };
const rowOf = (terminals = startedTask.terminals): WorkRow => ({ kind: 'task', key: startedTask.id, task: { ...startedTask, terminals }, session: null, here: [] });
const monitor = (ports: unknown, nowMs = 0) => ({ nowMs, load: { status: 'on', sample: { ports } }, worktrees: [{ id: 'tree', path: startedTask.folder }] }) as unknown as Monitor;
const none: unknown[] = [];
const server = [{ isServer: true, worktreeId: 'tree' }];

beforeEach(() => void terminalRunsProgram.mockReset().mockResolvedValue(false));

it('tells of a server in the folder, also while a sample leaves the ports out', () => {
  const { result, rerender } = renderHook(({ ports }) => useTasksThatRun([rowOf()], monitor(ports)), { initialProps: { ports: server as unknown } });
  expect([...result.current]).toEqual([startedTask.id]);
  rerender({ ports: null });
  expect([...result.current]).toEqual([startedTask.id]);
  rerender({ ports: none });
  expect([...result.current]).toEqual([]);
});

it('tells of a command in a terminal beside the agent until it is over', async () => {
  terminalRunsProgram.mockResolvedValue(true);
  const { result, rerender } = renderHook(({ nowMs }) => useTasksThatRun([rowOf([shell])], monitor(none, nowMs)), { initialProps: { nowMs: 0 } });
  await waitFor(() => expect([...result.current]).toEqual([startedTask.id]));
  terminalRunsProgram.mockRejectedValue(new Error('gone'));
  rerender({ nowMs: 5000 });
  await waitFor(() => expect([...result.current]).toEqual([]));
});
