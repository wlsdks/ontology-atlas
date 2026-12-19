/** How long an idle task may wait for an idle period before it runs anyway. */
export const IDLE_TIMEOUT_MS = 2000;

/**
 * Runs `callback` when the browser is idle, or after `timeout` milliseconds at the latest; returns a
 * cancel. Serves background work that must not compete with input: a warm cache, a prefetch.
 * Where the browser has no idle callback (WebKit), the next task stands in for an idle period.
 */
export function whenIdle(callback: () => void, { timeout = IDLE_TIMEOUT_MS }: { timeout?: number } = {}): () => void {
  if (typeof requestIdleCallback === 'function') {
    const idle = requestIdleCallback(() => callback(), { timeout });
    return () => cancelIdleCallback(idle);
  }
  const timer = setTimeout(callback, 0);
  return () => clearTimeout(timer);
}
