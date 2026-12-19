import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deadline, holdFor, pollAgain, afterRest } from './delays';
import { sleep } from './sleep';
import { TimeoutError, withTimeout } from './with-timeout';
import { whenIdle } from './when-idle';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('sleep', () => {
  it('resolves after its time, and an abort rejects it with the reason', async () => {
    let done = false;
    const pause = sleep(300).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(299);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pause;
    expect(done).toBe(true);

    const stop = new AbortController();
    const stopped = sleep(300, stop.signal);
    stop.abort('left');
    await expect(stopped).rejects.toBe('left');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the named delays', () => {
  it.each([['pollAgain', pollAgain], ['deadline', deadline], ['holdFor', holdFor], ['afterRest', afterRest]] as const)(
    '%s runs once its time has passed, and a cancel before then withdraws it',
    (_name, delay) => {
      const run = vi.fn();
      delay(run, 200);
      vi.advanceTimersByTime(199);
      expect(run).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(run).toHaveBeenCalledTimes(1);
      const withdrawn = vi.fn();
      delay(withdrawn, 200)();
      vi.advanceTimersByTime(200);
      expect(withdrawn).not.toHaveBeenCalled();
    },
  );
});

describe('withTimeout', () => {
  it('passes an answer through and leaves no timer behind', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with a TimeoutError when the answer does not come in time', async () => {
    const waiting = withTimeout(new Promise(() => {}), 1000);
    const outcome = expect(waiting).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
  });
});

describe('whenIdle', () => {
  it('asks the browser for an idle period with a bound, and a cancel withdraws it', () => {
    const idle = vi.fn((_callback: IdleRequestCallback, _options?: IdleRequestOptions) => 4);
    const cancelIdle = vi.fn();
    vi.stubGlobal('requestIdleCallback', idle);
    vi.stubGlobal('cancelIdleCallback', cancelIdle);
    const run = vi.fn();
    const cancel = whenIdle(run, { timeout: 500 });
    expect(idle).toHaveBeenCalledWith(expect.any(Function), { timeout: 500 });
    idle.mock.calls[0][0]({ didTimeout: false, timeRemaining: () => 10 });
    expect(run).toHaveBeenCalledTimes(1);
    cancel();
    expect(cancelIdle).toHaveBeenCalledWith(4);
  });

  it('runs on the next task where the browser has no idle callback', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const run = vi.fn();
    whenIdle(run);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(1);
    const later = vi.fn();
    whenIdle(later)();
    vi.advanceTimersByTime(0);
    expect(later).not.toHaveBeenCalled();
  });
});
