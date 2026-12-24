/** What a source says before its first answer and when it could not be read; the runtime behind the reads is not real. */
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  readWorkStatus: vi.fn<ReadOf<'work_status_read'>>(),
  readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>(async () => null),
  setAgentSessionsRead: vi.fn(async () => undefined),
  setSessionNamesRead: vi.fn(async () => undefined),
}));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));
const bound = vi.hoisted(() => ({ now: { root: null as string | null, goneProject: null, unread: false, settled: false } }));
vi.mock('@/features/harness-report', () => ({ useBoundCodeFolder: () => bound.now }));

import { useHarnessRows, useSessionRows } from './use-for-you-sources';
import type { ReadOf } from '@/tests/helpers/late-read';
import { boardAnswer } from '@/tests/helpers/work-status-answers';

afterEach(cleanup);

const sessionsAfter = async (answer: ReadOf<'work_status_read'>) => {
  native.readWorkStatus.mockImplementation(answer);
  const { result } = renderHook(() => useSessionRows('/repo'));
  expect(result.current.read.status).toBe('pending');
  await waitFor(() => expect(result.current.read.status).not.toBe('pending'));
  return result.current;
};

it.each([
  ['the read is refused', () => Promise.reject(new Error('runtime gone'))],
  ['the folder is unreadable', async () => boardAnswer({ status: 'unreadable' })],
  ['Git refuses the repository', async () => boardAnswer({ status: 'git-refused' })],
])('says the sessions were not read when %s, so the page does not say nothing waits', async (_why, answer) => {
  expect(await sessionsAfter(answer)).toEqual({ read: { status: 'failed' }, working: null });
});

it.each(['not-repository', 'git-missing', 'ungranted'] as const)('counts a folder with no repository to read (%s) as nothing waiting', async (status) => {
  expect(await sessionsAfter(async () => boardAnswer({ status }))).toEqual({ read: { status: 'ready', rows: [] }, working: null });
});

it('waits for Harness until it is known which code folder is connected, and counts none as nothing waiting', () => {
  const { result, rerender } = renderHook(() => useHarnessRows(null, bound.now));
  expect(result.current.read).toEqual({ status: 'pending' });
  bound.now = { ...bound.now, settled: true };
  rerender();
  expect(result.current.read).toEqual({ status: 'ready', rows: [] });
});

it('says Harness was not read when the record of the connected code folder could not be', () => {
  bound.now = { root: null, goneProject: null, unread: true, settled: true };
  const { result } = renderHook(() => useHarnessRows(null, bound.now));
  expect(result.current.read).toEqual({ status: 'failed' });
});
