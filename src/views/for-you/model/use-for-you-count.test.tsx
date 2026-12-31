import type { PropsWithChildren } from 'react';
import { IntlProvider } from 'use-intl';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { LocalVaultProvider } from '@/entities/vault-session';
import { boardAnswer, worktreeAnswer } from '@/tests/helpers/work-status-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';
import type { ReadOf } from '@/tests/helpers/late-read';
import type { WaitingAgentsNow } from '@/shared/contract/waiting-agents';
import en from '../../../../messages/en.json';
import { useForYouCount } from './use-for-you-count';
import { useSessionRows } from './use-for-you-sources';
import { closedPageWaits } from './waiting-tasks';

const native = vi.hoisted(() => ({ readWorkStatus: vi.fn<ReadOf<'work_status_read'>>(), readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>(), setAgentSessionsRead: vi.fn(async () => undefined), setSessionNamesRead: vi.fn(async () => undefined) }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-for-you', async (original) => ({ ...(await original<object>()), readForYouRowCount: async () => 2 }));

/** Tells the page who waits, as the menu bar knows it; every other stream says nothing here. */
let tellWaits: (now: WaitingAgentsNow) => void;
beforeEach(() => {
  native.readAgentSessions.mockClear();
  vi.stubGlobal('__TAURI_INTERNALS__', {
    transformCallback: () => 1,
    unregisterCallback: () => {},
    invoke: invokeOf({ waiting_agents: { open: (_, tell) => { tellWaits = tell.snapshot; } } }, () => new Promise(() => {})),
  });
});
afterEach(() => vi.unstubAllGlobals());

const InFolder = ({ children }: PropsWithChildren) => (
  <IntlProvider locale="en" messages={en}><LocalVaultProvider>{children}</LocalVaultProvider></IntlProvider>
);

it('counts the sessions the page lists while the page is open, and asks for none while it is closed', async () => {
  native.readWorkStatus.mockResolvedValue(boardAnswer({ worktrees: [worktreeAnswer('feat-a')] }));
  native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'waitingApproval' }] });
  const rail = renderHook(() => useForYouCount('/repo', 1), { wrapper: InFolder });
  await waitFor(() => expect(rail.result.current).toBe(2));
  expect(native.readAgentSessions).not.toHaveBeenCalled();

  const page = renderHook(() => useSessionRows('/repo'), { wrapper: InFolder });
  await waitFor(() => expect(page.result.current.read).toMatchObject({ status: 'ready', rows: [{ kind: 'session' }] }));
  await waitFor(() => expect(rail.result.current).toBe(3));

  const asked = native.readAgentSessions.mock.calls.length;
  act(() => page.unmount());
  expect(rail.result.current).toBe(2);
  expect(native.readAgentSessions).toHaveBeenCalledTimes(asked);
});

it('counts what the menu bar knows of this repository while the page is closed, and asks for no list', async () => {
  const rail = renderHook(() => useForYouCount('/repo', 1), { wrapper: InFolder });
  await waitFor(() => expect(rail.result.current).toBe(2));
  act(() => tellWaits({ repositories: [{ folders: ['/other'], sessions: 4, tasks: [] }, { folders: ['/code', '/repo'], sessions: 2, tasks: ['7'] }] }));
  expect(rail.result.current).toBe(5);
  act(() => tellWaits({ repositories: [] }));
  expect(rail.result.current).toBe(2);
  expect(native.readAgentSessions).not.toHaveBeenCalled();
});

it('goes by the list of the open page once it is read, and by the menu bar until then', async () => {
  native.readWorkStatus.mockResolvedValue(boardAnswer({ worktrees: [worktreeAnswer('feat-a')] }));
  let answer!: (list: Awaited<ReturnType<typeof native.readAgentSessions>>) => void;
  native.readAgentSessions.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const rail = renderHook(() => useForYouCount('/repo', 1), { wrapper: InFolder });
  await waitFor(() => expect(rail.result.current).toBe(2));
  act(() => tellWaits({ repositories: [{ folders: ['/repo'], sessions: 2, tasks: [] }] }));
  const page = renderHook(() => useSessionRows('/repo'), { wrapper: InFolder });
  await waitFor(() => expect(native.readAgentSessions).toHaveBeenCalled());
  expect(rail.result.current).toBe(4);
  await act(async () => answer({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'waitingApproval' }] }));
  await waitFor(() => expect(rail.result.current).toBe(3));
  act(() => page.unmount());
  expect(rail.result.current).toBe(4);
});

it('goes by the deepest repository that holds the folder, as the open documents lie inside one', () => {
  const known = { repositories: [{ folders: ['/repo', '/repo-fix'], sessions: 3, tasks: [] }, { folders: ['/repo/vendor/till'], sessions: 0, tasks: [] }] };
  expect(['/repo/docs/ontology', '/repo-fix', '/repo/vendor/till/docs', '/repository'].map((folder) => closedPageWaits(known, folder, []))).toEqual([3, 3, 0, 0]);
});

it('counts a task once whose question Atlas heard and whose session the menu bar knows too', () => {
  const heard = { kind: 'session', worktreeId: '7', worktree: 'refund', task: null, branch: 'refund', path: '/repo-refund', state: 'approval', firstSeenMs: 1 } as const;
  const known = { repositories: [{ folders: ['/repo'], sessions: 1, tasks: ['7'] }] };
  expect(closedPageWaits(known, '/repo', [heard])).toBe(2);
  expect(closedPageWaits(known, '/repo', [])).toBe(2);
  expect(closedPageWaits(known, null, [heard])).toBe(1);
});
