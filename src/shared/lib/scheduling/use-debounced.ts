import { useEffect, useState } from 'react';

/**
 * `value` once it has held still for `delay` milliseconds; the first value at once.
 * Serves work that should follow typing, not every keystroke: a search, a save, a measure.
 */
export function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return;
    const timer = setTimeout(() => setSettled(() => value), Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [settled, value, delay]);
  return settled;
}
