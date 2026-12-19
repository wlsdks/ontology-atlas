import { useEffect } from 'react';
import { useLatestRef } from '../use-latest-ref';

/** `after` milliseconds from when it is set, or `at` an epoch time a record names. */
export type TimeoutWhen = { after: number } | { at: number };

/**
 * Runs `callback` once, when `when` comes, while the component lives. Serves a lifetime or a
 * deadline measured in time: feedback that clears (`{ after }`), a cooldown that expires at the time
 * its record states (`{ at }`, at once when already past). `null` or a non-finite time disarms it;
 * a different time starts the wait again; the latest callback is the one that runs.
 */
export function useTimeout(callback: () => void, when: TimeoutWhen | null): void {
  const latest = useLatestRef(callback);
  const after = when && 'after' in when ? when.after : null;
  const at = when && 'at' in when ? when.at : null;
  useEffect(() => {
    const delay = after ?? (at === null ? null : at - Date.now());
    if (delay === null || !Number.isFinite(delay)) return;
    const timer = setTimeout(() => latest.current(), Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [after, at, latest]);
}
