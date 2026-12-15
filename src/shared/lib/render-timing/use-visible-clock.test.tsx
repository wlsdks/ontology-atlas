import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useVisibleClock } from './use-visible-clock';

const TEN_MINUTES_MS = 10 * 60_000;
let hidden = false;
let ticks = 0;

function setHidden(next: boolean) {
  hidden = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('a clock that sleeps with its window', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 15, 9) });
    hidden = false;
    ticks = 0;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'));
    const setInterval = window.setInterval.bind(window);
    const counted = (handler: () => void, delay?: number) =>
      setInterval(() => {
        ticks += 1;
        handler();
      }, delay);
    vi.spyOn(window, 'setInterval').mockImplementation(counted as typeof window.setInterval);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([30_000, 60_000])('wakes 0 times in ten hidden minutes at a %i ms tick, and every tick while visible', (tickMs) => {
    renderHook(() => useVisibleClock(tickMs));
    act(() => setHidden(true));
    act(() => vi.advanceTimersByTime(TEN_MINUTES_MS));
    expect(ticks).toBe(0);

    act(() => setHidden(false));
    act(() => vi.advanceTimersByTime(TEN_MINUTES_MS));
    expect(ticks).toBe(TEN_MINUTES_MS / tickMs);
  });

  it('reads the clock as the window comes back, before any tick', () => {
    const { result } = renderHook(() => useVisibleClock(60_000));
    act(() => setHidden(true));
    act(() => vi.advanceTimersByTime(TEN_MINUTES_MS));
    act(() => setHidden(false));
    expect(result.current).toBe(Date.now());
    expect(ticks).toBe(0);
  });

  it('mounted while hidden, it starts no timer until shown', () => {
    hidden = true;
    renderHook(() => useVisibleClock(30_000));
    act(() => vi.advanceTimersByTime(TEN_MINUTES_MS));
    expect(window.setInterval).not.toHaveBeenCalled();
  });
});
