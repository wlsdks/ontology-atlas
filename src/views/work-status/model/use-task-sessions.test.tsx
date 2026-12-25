import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';

import type { AgentSessionRow } from '@/shared/lib/work-status/tauri-work-status';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import { workRowsOf, waitsForPerson } from '../ui/work/work-rows';
import { monitorOf } from './monitor.fixture';
import { useTaskSessions } from './use-task-sessions';

const NOW = 1_798_000_000_000;
const rowIn = (state: AgentSessionRow['state']) => {
  const rows: AgentSessionRow[] = [{ worktreeId: startedTask.id, pid: 41, state }];
  const look = { nowMs: NOW, commandReads: new Map(), seen: new Set<string>() };
  const { result } = renderHook(() => useTaskSessions(rows, look, true));
  return workRowsOf([startedTask], { ...monitorOf({}), inTasks: result.current, nowMs: NOW, sessions: [], board: { groups: [], counts: { agents: 0, subagents: 0, worktrees: 0 } } }, {}).rows[0]!.session;
};

it('says that a task of another project waits, and no longer once its word is too old to stand', () => {
  expect(waitsForPerson(rowIn('waitingApproval'))).toBe(true);
  const session = rowIn(null);
  expect(session).not.toBeNull();
  expect(waitsForPerson(session)).toBe(false);
  expect(session?.agent.state).toBe('working');
});
