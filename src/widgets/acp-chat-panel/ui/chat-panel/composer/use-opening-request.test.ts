// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { describe, expect, it, vi } from 'vitest';

import { useOpeningRequest } from './use-opening-request';

type Options = Parameters<typeof useOpeningRequest>[0];

function mount(options: Partial<Options>) {
  const connectStoppedRef = { current: false };
  const stands = {
    markConnectStopped: vi.fn(), setHistoryOpen: vi.fn(), sendInvestigation: vi.fn(), sendHeldRequest: vi.fn(), onOpeningTakesTurn: vi.fn(),
    reopen: vi.fn(async () => {}), send: vi.fn(async () => true),
  };
  renderHook(() => useOpeningRequest({
    openingRequest: { text: 'Record the answer.', nonce: 3 },
    openingScopeMismatch: false,
    runtimeId: 'claude-acp',
    vaultRoot: '/vault',
    liveOpeningRequest: { current: { sessionEnabled: true, openingScopeMismatch: false, runtimeId: 'claude-acp', vaultRoot: '/vault' } },
    status: 'ready',
    pending: null,
    resting: false,
    appWritten: false,
    connectStoppedRef,
    folderHeld: false,
    heldRequest: null,
    ...stands,
    ...options,
  }));
}

function mountReadySession(sent: boolean) {
  const onOpeningRequestUnsent = vi.fn();
  const send = vi.fn(() => Promise.resolve(sent));
  mount({ send, onOpeningRequestUnsent });
  return { send, onOpeningRequestUnsent };
}

describe('useOpeningRequest', () => {
  it('tells its host when the ready session did not start a plain opening request', async () => {
    const refused = mountReadySession(false);
    await waitFor(() => expect(refused.onOpeningRequestUnsent).toHaveBeenCalledWith(3));
    const started = mountReadySession(true);
    await waitFor(() => expect(started.send).toHaveBeenCalledWith('Record the answer.', undefined, undefined));
    await Promise.resolve();
    expect(started.onOpeningRequestUnsent).not.toHaveBeenCalled();
  });

  it('says that the request is stuck where the second start is refused before anything of it was drawn', async () => {
    const reopen = vi.fn(async () => {});
    const onOpeningRequestStuck = vi.fn();
    mount({ status: 'error', reopen, onOpeningRequestStuck });
    await waitFor(() => expect(onOpeningRequestStuck).toHaveBeenCalledWith(3));
    expect(reopen).toHaveBeenCalledTimes(1);
  });
});
