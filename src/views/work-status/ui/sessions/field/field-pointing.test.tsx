import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFieldPointing, POINT_REST_MS } from './field-pointing';

describe('createFieldPointing', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('tells nothing while the pointer crosses the rows, and the one it rests on', () => {
    const pointing = createFieldPointing();
    const told = vi.fn();
    pointing.subscribe(told);
    for (const key of ['k1', 'k2', 'k3']) {
      pointing.pointAt(key);
      vi.advanceTimersByTime(POINT_REST_MS - 1);
    }
    expect(told).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(pointing.read().session).toBe('k3');
    pointing.pointAt(null);
    pointing.pointAt('k3');
    vi.advanceTimersByTime(POINT_REST_MS);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('forgets a rest nobody waits for any more', () => {
    const pointing = createFieldPointing();
    const leave = pointing.subscribe(() => undefined);
    pointing.pointAt('k1');
    leave();
    vi.advanceTimersByTime(POINT_REST_MS);
    expect(pointing.read().session).toBeNull();
  });
});
