// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { describe, expect, it, vi } from 'vitest';

import { useOpeningRequest } from './use-opening-request';

function mountReadySession(sent: boolean) {
  const onOpeningRequestUnsent = vi.fn();
  const send = vi.fn(() => Promise.resolve(sent));
  renderHook(() => useOpeningRequest({
    openingRequest: { text: 'Record the answer.', nonce: 3 },
    openingScopeMismatch: false,
    runtimeId: 'claude-acp',
    vaultRoot: '/vault',
    liveOpeningRequest: { current: { sessionEnabled: true, openingScopeMismatch: false, runtimeId: 'claude-acp', vaultRoot: '/vault' } },
    status: 'ready',
    pending: null,
    send,
    sendInvestigation: vi.fn(),
    switchSession: vi.fn(),
    reopen: vi.fn(),
    sessionId: 's-1',
    appWritten: false,
    connectStoppedRef: { current: false },
    markConnectStopped: vi.fn(),
    setHistoryOpen: vi.fn(),
    onOpeningRequestUnsent,
    heldRequest: null,
    sendHeldRequest: vi.fn(),
    onOpeningTakesTurn: vi.fn(),
  }));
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
});
