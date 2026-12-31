import { act, renderHook } from '@testing-library/react';
import { useEffect, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isPastLook, lookAtGitAgain, useGitLook } from './git-look';

describe('when Git is looked at again', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('looks once for a return to the window, though both its focus and its visibility tell of it', () => {
    const { result, unmount } = renderHook(() => useGitLook());
    const before = result.current;
    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current).toBe(before + 1);
    unmount();
  });

  it('looks each minute a screen asks about Git, not while the window is hidden, and stops with the last screen', () => {
    const map = renderHook(() => useGitLook());
    const list = renderHook(() => useGitLook());
    const before = map.result.current;
    act(() => void vi.advanceTimersByTime(60_000));
    expect([map.result.current, list.result.current]).toEqual([before + 1, before + 1]);

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(map.result.current).toBe(before + 1);

    map.unmount();
    list.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tells every screen of a look a pass asked for', () => {
    const { result, unmount } = renderHook(() => useGitLook());
    let raised = 0;
    act(() => {
      raised = lookAtGitAgain();
    });
    expect(result.current).toBe(raised);
    unmount();
  });

  it('has a question go out once from a page that looks again as it opens', () => {
    const asked: number[] = [];
    const { unmount } = renderHook(() => {
      const look = useGitLook();
      useEffect(() => { if (!isPastLook(look)) asked.push(look); }, [look]);
      useLayoutEffect(() => { lookAtGitAgain(); }, []);
      return look;
    });
    expect(asked).toHaveLength(1);
    act(() => void lookAtGitAgain());
    expect(asked).toEqual([asked[0], asked[0]! + 1]);
    unmount();
  });
});
