import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => ({ agentActivityLog: [], agentActivityStatus: null, acpWorkReceipts: [], manifest: null, status: 'idle' }),
  useVaultIdentityScope: () => 'test',
}));
vi.mock('@/shared/lib/preferences/agent-activity-preferences', () => ({
  useAgentActivityStatusEnabled: () => true,
  useAgentNotificationsEnabled: () => true,
  useMutedAgentNotificationKinds: () => new Set(),
}));
vi.mock('use-intl', () => ({ useLocale: () => 'en' }));

import { useAgentActivityFeed } from './use-agent-activity-feed';

const TEN_MINUTES_MS = 10 * 60_000;

describe('the app-wide work feed in a hidden window', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('wakes 0 times in ten hidden minutes and twice a minute once shown', () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 15, 9) });
    let visibility: DocumentVisibilityState = 'hidden';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    const { result } = renderHook(() => useAgentActivityFeed());
    const shown: number[] = [];
    const record = () => shown.push(result.current.nowMs);
    record();
    act(() => vi.advanceTimersByTime(TEN_MINUTES_MS));
    record();
    expect(new Set(shown).size).toBe(1);

    visibility = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const back = result.current.nowMs;
    expect(back).toBe(Date.now());
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current.nowMs - back).toBe(60_000);
  });
});
