// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

const bridge = vi.hoisted(() => ({
  available: true,
  readState: vi.fn(),
  keep: vi.fn(),
  listeners: [] as Array<() => void>,
}));

vi.mock('@/shared/lib/harness-improve/tauri-harness-improve', () => ({
  harnessImproveAvailable: () => bridge.available,
  readHarnessImproveState: bridge.readState,
  keepHarnessImprove: bridge.keep,
  undoHarnessImprove: vi.fn(),
  dismissHarnessImprove: vi.fn(),
  restoreHarnessImprove: vi.fn(),
  chooseHarnessImproveMemoryFolder: vi.fn(),
  checkHarnessImproveNow: vi.fn(),
  markHarnessImproveNoticeShown: vi.fn(),
  subscribeHarnessImproveChanged: (listener: () => void) => {
    bridge.listeners.push(listener);
    return () => {
      bridge.listeners = bridge.listeners.filter((each) => each !== listener);
    };
  },
}));

import { useHarnessImprove } from './use-harness-improve';

function stateWith(badgeCount: number): HarnessImproveState {
  return { badgeCount } as HarnessImproveState;
}

afterEach(() => {
  bridge.available = true;
  bridge.readState.mockReset();
  bridge.keep.mockReset();
  bridge.listeners = [];
});

describe('useHarnessImprove', () => {
  it('reads the state, re-reads on the changed event and after an action, and unsubscribes', async () => {
    bridge.readState
      .mockResolvedValueOnce(stateWith(2))
      .mockResolvedValueOnce(stateWith(1))
      .mockResolvedValueOnce(stateWith(0));
    bridge.keep.mockRejectedValueOnce('changedSince');

    const { result, unmount } = renderHook(() => useHarnessImprove('/repo'));
    expect(result.current.load).toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.load).toEqual({ status: 'ready', state: stateWith(2) }));

    act(() => bridge.listeners.forEach((listener) => listener()));
    await waitFor(() => expect(result.current.load).toEqual({ status: 'ready', state: stateWith(1) }));

    await act(async () => {
      await expect(result.current.actions.keep('longCall', 'en')).rejects.toBe('changedSince');
    });
    expect(bridge.keep).toHaveBeenCalledWith('/repo', 'longCall', 'en');
    await waitFor(() => expect(result.current.load).toEqual({ status: 'ready', state: stateWith(0) }));
    expect(bridge.readState.mock.calls).toEqual([['/repo'], ['/repo'], ['/repo']]);

    unmount();
    expect(bridge.listeners).toEqual([]);
  });

  it('reads nothing without a repository or on the web', () => {
    const { result } = renderHook(() => useHarnessImprove(null));
    expect(result.current.load).toEqual({ status: 'unavailable' });

    bridge.available = false;
    const web = renderHook(() => useHarnessImprove('/repo'));
    expect(web.result.current.load).toEqual({ status: 'unavailable' });
    expect(bridge.readState).not.toHaveBeenCalled();
    expect(bridge.listeners).toEqual([]);
  });
});
