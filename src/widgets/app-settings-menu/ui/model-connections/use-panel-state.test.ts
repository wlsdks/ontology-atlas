import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAnnouncer } from './use-panel-state';

describe('useAnnouncer', () => {
  it('reads the newest sentence at once, as a new node even when it repeats the last', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAnnouncer());
    act(() => {
      result.current.announce('saved');
      result.current.announce('replaced');
    });
    expect(result.current.announcement.message).toBe('replaced');
    const first = result.current.announcement.serial;
    act(() => result.current.announce('replaced'));
    expect(result.current.announcement).toEqual({ message: 'replaced', serial: first + 1 });
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('reads nothing for a request that finishes after the panel closed', () => {
    const { result, unmount } = renderHook(() => useAnnouncer());
    const { announce } = result.current;
    unmount();
    announce('saved');
    expect(result.current.announcement.message).toBe('');
  });
});
