import type { PropsWithChildren } from 'react';
import { IntlProvider } from 'use-intl';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { LocalVaultProvider } from '@/entities/vault-session';
import { boardAnswer, worktreeAnswer } from '@/tests/helpers/work-status-answers';
import type { ReadOf } from '@/tests/helpers/late-read';
import en from '../../../../messages/en.json';
import { useForYouCount } from './use-for-you-count';
import { useSessionRows } from './use-for-you-sources';

const native = vi.hoisted(() => ({ readWorkStatus: vi.fn<ReadOf<'work_status_read'>>(), readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>(), setAgentSessionsRead: vi.fn(async () => undefined), setSessionNamesRead: vi.fn(async () => undefined) }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-for-you', async (original) => ({ ...(await original<object>()), readForYouRowCount: async () => 2 }));

// Auto-pull's news come over a stream of the app, which says nothing here.
beforeEach(() => vi.stubGlobal('__TAURI_INTERNALS__', { transformCallback: () => 1, unregisterCallback: () => {}, invoke: () => new Promise(() => {}) }));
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
