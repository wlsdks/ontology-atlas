// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useLatestPress } from './use-latest-press';

function deferred() {
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('useLatestPress', () => {
  it('answers a press the page is still waiting on', async () => {
    const { result } = renderHook(() => useLatestPress());
    const answer = vi.fn();
    const check = deferred();
    result.current(() => check.promise, answer);
    check.resolve(true);
    await check.promise;
    expect(answer).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('never answers once the page is gone', async () => {
    const { result, unmount } = renderHook(() => useLatestPress());
    const answer = vi.fn();
    const check = deferred();
    result.current(() => check.promise, answer);
    unmount();
    check.resolve(true);
    await check.promise;
    expect(answer).not.toHaveBeenCalled();
  });

  it('answers only the latest of two presses', async () => {
    const { result } = renderHook(() => useLatestPress());
    const first = vi.fn();
    const second = vi.fn();
    const slow = deferred();
    const quick = deferred();
    result.current(() => slow.promise, first);
    result.current(() => quick.promise, second);
    quick.resolve(true);
    slow.resolve(true);
    await Promise.all([quick.promise, slow.promise]);
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });
});
