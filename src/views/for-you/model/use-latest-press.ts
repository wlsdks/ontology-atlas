import { useCallback, useEffect, useRef } from 'react';

/**
 * A press whose answer comes later: `press(ask, answer)` hands `answer` what `ask` resolved to only
 * while the page is still mounted and no later press came in, so a person who moved elsewhere while
 * a row was checked is never carried back by it.
 */
export function useLatestPress(): <T>(ask: () => Promise<T>, answer: (value: T) => void) => void {
  const latest = useRef(0);
  useEffect(() => {
    // Unmounting outdates every press still waiting.
    const outdate = () => {
      latest.current += 1;
    };
    return outdate;
  }, []);
  return useCallback(<T,>(ask: () => Promise<T>, answer: (value: T) => void) => {
    latest.current += 1;
    const press = latest.current;
    void ask().then((value) => {
      if (press === latest.current) answer(value);
    });
  }, []);
}
