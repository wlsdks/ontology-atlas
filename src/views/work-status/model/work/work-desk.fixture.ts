import { vi } from 'vitest';

import { scriptedStartedWork, startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink, TaskTerminal } from '@/shared/lib/started-work/started-work-link';

import type { readKeptStart } from './kept-start';
import { createWorkDesk } from './work-desk';

export const claude = startedTask.terminals[0]!;
export const shell: TaskTerminal = { id: 's1', kind: 'shell', isRunning: true, agent: null, told: null };
export const endedClaude: TaskTerminal = { ...claude, agent: { is: 'ended', status: 0 } };

/** A desk over a list the test changes, and what it asked of its parts. */
export function deskOver(tasks: StartedTask[], calls: Partial<StartedWorkLink> = {}, written: ReturnType<typeof readKeptStart> = null) {
  const listed = { tasks };
  const link = scriptedStartedWork({ list: vi.fn(async () => ({ is: 'done' as const, value: listed.tasks })), ...calls });
  const opened = new Map<string, { focus: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; library: { cols: number; rows: number }; enter: () => void; report: () => void; finish: () => void }>();
  const open = vi.fn((id: string) => {
    const heard: (() => void)[] = [];
    const told: (() => void)[] = [];
    const reported: (() => void)[] = [];
    let hasEnded = false;
    const terminal = { focus: vi.fn(), close: vi.fn(), library: { cols: 90, rows: 29 }, onEnter: (listener: () => void) => heard.push(listener), enter: () => heard.forEach((listener) => listener()),
      onReport: (listener: () => void) => reported.push(listener), report: () => reported.forEach((listener) => listener()),
      status: () => ({ hasEnded }), onStatus: (listener: () => void) => told.push(listener), finish: () => { hasEnded = true; told.forEach((listener) => listener()); } };
    opened.set(id, terminal);
    return terminal;
  });
  const clock = { nowMs: 1000 };
  const end = vi.fn(async (id: string) => {
    listed.tasks = listed.tasks.map((task) => ({ ...task, terminals: task.terminals.filter((terminal) => terminal.id !== id) }));
  });
  let id = 0;
  const asks = { report: true, ticket: true };
  const runsProgram = vi.fn(async (): Promise<boolean | null> => null);
  const folders = { tidy: vi.fn(async (_task: string) => true), bringBack: vi.fn(async (_task: string) => {}), letGo: vi.fn(async (_task: string, _branchTip: string | null) => true) };
  return { asks, end, runsProgram, folders, desk: createWorkDesk({ folders, link, open, end, runsProgram, now: () => clock.nowMs, newId: () => `box-${(id += 1)}`, asksReport: () => asks.report, writesTicket: () => asks.ticket, written }), link, listed, open, opened, clock };
}
