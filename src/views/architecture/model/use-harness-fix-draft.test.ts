// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { consumeQueuedAgentChatIntent, subscribeAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';

import { useHarnessFixDraft } from './use-harness-fix-draft';

const mocks = vi.hoisted(() => ({ detect: vi.fn(), push: vi.fn() }));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: mocks.push }) };
});
vi.mock('@/shared/lib/agent-chat/agent-runtimes', () => ({ detectAgentRuntimes: () => mocks.detect() }));

const ready = { id: 'claude-acp', label: 'Claude Code', state: 'ready', verified: true };

describe('useHarnessFixDraft', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    mocks.push.mockClear();
  });

  it('leaves the person on Harness when the talk beside it takes the draft', async () => {
    mocks.detect.mockResolvedValue([ready]);
    const taken: unknown[] = [];
    const stop = subscribeAgentChatIntent((...request) => {
      taken.push(request);
      return true;
    });
    const { result } = renderHook(() => useHarnessFixDraft('/work/app/atlas'));
    await waitFor(() => expect(result.current).not.toBeNull());
    act(() => result.current!('Restore the hook script.'));
    stop();
    expect(taken).toEqual([[null, 'Restore the hook script.', '/work/app/atlas', 'draft']]);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(consumeQueuedAgentChatIntent()).toBeUndefined();
  });

  it('queues the draft for this folder and opens the map when no talk beside it takes it', async () => {
    mocks.detect.mockResolvedValue([ready]);
    const { result } = renderHook(() => useHarnessFixDraft('/work/app/atlas'));
    await waitFor(() => expect(result.current).not.toBeNull());
    act(() => result.current!('Restore the hook script.'));
    expect(consumeQueuedAgentChatIntent()).toEqual({
      runtimeId: null,
      prompt: 'Restore the hook script.',
      vaultRoot: '/work/app/atlas',
      mode: 'draft',
    });
    expect(mocks.push).toHaveBeenCalledWith('/topology/');
  });

  it('offers nothing while no agent can take the request', async () => {
    mocks.detect.mockResolvedValue(null);
    const { result } = renderHook(() => useHarnessFixDraft('/work/app/atlas'));
    await act(() => Promise.resolve());
    expect(result.current).toBeNull();
  });

  it.each([
    ['unverified', { verified: false }],
    ['signed out', { state: 'login-needed' }],
    ['one that has no conversation in Atlas', { id: 'opencode' }],
  ])('offers nothing when the only agent is %s', async (_, over) => {
    mocks.detect.mockResolvedValue([{ ...ready, ...over }]);
    const { result } = renderHook(() => useHarnessFixDraft('/work/app/atlas'));
    await act(() => Promise.resolve());
    expect(result.current).toBeNull();
  });

  it('admits an agent whose sign-in check failed rather than hiding one that works', async () => {
    mocks.detect.mockResolvedValue([{ ...ready, state: 'login-unknown' }]);
    const { result } = renderHook(() => useHarnessFixDraft('/work/app/atlas'));
    await waitFor(() => expect(result.current).not.toBeNull());
  });
});
