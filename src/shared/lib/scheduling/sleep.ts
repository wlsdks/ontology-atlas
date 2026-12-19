/** Withdraws a pending delay; after the delay ran it does nothing. */
export type CancelDelay = () => void;

/**
 * Runs `callback` once `ms` milliseconds pass, unless cancelled first; returns the cancel.
 * Serves a delay that is the point, outside a component or across several of its effects: a
 * lifetime, a throttle window, a poll interval, a retry's back-off. A component's single lifetime
 * is `useTimeout`. Never a wait for React, layout or another store: fix the order instead.
 */
export function afterDelay(callback: () => void, ms: number): CancelDelay {
  const timer = setTimeout(callback, Math.max(0, ms));
  return () => clearTimeout(timer);
}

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
