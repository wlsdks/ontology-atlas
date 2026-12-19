import { useEffect, useRef, useState } from 'react';
import { afterDelay } from '@/shared/lib/scheduling/sleep';

export function usePacedValue<T>(value: T, intervalMs: number): T {
  const [shown, setShown] = useState(value);
  const shownAt = useRef<number | null>(null);

  useEffect(() => {
    const now = performance.now();
    const wait = shownAt.current === null ? 0 : Math.max(0, shownAt.current + intervalMs - now);
    const timer = afterDelay(() => {
      shownAt.current = performance.now();
      setShown(value);
    }, wait);
    return () => timer();
  }, [value, intervalMs]);

  return shown;
}
