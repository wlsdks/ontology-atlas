/**
 * Resolves after `ms` milliseconds; rejects with the signal's reason when it aborts first.
 * Serves a pause a protocol names: a backoff between attempts, a poll interval.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const abort = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, Math.max(0, ms));
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** The rejection `withTimeout` gives when its bound passes first. */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No answer within ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

/**
 * `promise`'s outcome, or a `TimeoutError` once `ms` milliseconds pass without one.
 * Serves a bounded wait on a peer that may never answer: a first reply, a revision to arrive.
 * The promise keeps running; pass the same signal to the work to stop it as well.
 */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(ms)), Math.max(0, ms));
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}
