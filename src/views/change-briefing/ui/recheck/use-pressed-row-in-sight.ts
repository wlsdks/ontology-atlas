import { useCallback, useEffect, useRef, type RefObject } from 'react';

const ENDS_IT = ['wheel', 'pointerdown', 'keydown'] as const;

/**
 * Keeps the row a person just pressed in sight while what it opens arrives and makes it taller, until
 * they do anything else. A row the list chose by itself moves nothing.
 */
export function usePressedRowInSight(list: RefObject<HTMLElement | null>): () => void {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback(() => {
    stop.current?.();
    const container = list.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(() => container.querySelector('[data-testid="recheck-row"][data-selected]')?.scrollIntoView({ block: 'nearest' }));
    const end = () => {
      sized.disconnect();
      for (const name of ENDS_IT) window.removeEventListener(name, end, true);
    };
    stop.current = end;
    sized.observe(container);
    for (const name of ENDS_IT) window.addEventListener(name, end, true);
  }, [list]);
}
