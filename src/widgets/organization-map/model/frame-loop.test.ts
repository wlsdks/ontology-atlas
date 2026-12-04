import { describe, expect, it } from 'vitest';

import { createFrameLoop } from './frame-loop';

function fakeScheduler() {
  const pending = new Map<number, (timeMs: number) => void>();
  let next = 1;
  let requested = 0;
  return {
    request(callback: (timeMs: number) => void) {
      requested += 1;
      pending.set(next, callback);
      return next++;
    },
    cancel(handle: number) {
      pending.delete(handle);
    },
    runFrame(timeMs: number) {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(timeMs);
    },
    get requested() {
      return requested;
    },
  };
}

describe('the organization map frame loop', () => {
  it('requests no frame once a frame says nothing moves, and wakes again on demand', () => {
    const scheduler = fakeScheduler();
    let movingFrames = 2;
    const loop = createFrameLoop(() => movingFrames-- > 0, scheduler);
    expect(scheduler.requested).toBe(0);
    loop.wake();
    loop.wake();
    expect(scheduler.requested).toBe(1);
    scheduler.runFrame(16);
    scheduler.runFrame(32);
    scheduler.runFrame(48);
    expect(loop.isAsleep()).toBe(true);
    const asleepAt = scheduler.requested;
    scheduler.runFrame(64);
    expect(scheduler.requested).toBe(asleepAt);
    loop.wake();
    expect(loop.isAsleep()).toBe(false);
  });
});
