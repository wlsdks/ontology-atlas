import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { scrollParent } from '@/shared/lib/list-rows/use-windowed-rows';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** Longer than a row takes to close (`--motion-base`). */
const CLOSING_MS = 400;

/** Keeps a pressed row where it stands on the screen while the open row above it gives up its height. */
export function useHeldRow(list: RefObject<HTMLElement | null>): (row: HTMLElement) => void {
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), []);
  return useCallback((row) => {
    release.current?.();
    const scroller = scrollParent(row);
    if (!list.current || !scroller || typeof ResizeObserver === 'undefined') return;
    const top = row.getBoundingClientRect().top;
    // An observer runs between layout and paint, so no frame shows the row elsewhere.
    const observer = new ResizeObserver(() => { scroller.scrollTop += row.getBoundingClientRect().top - top; });
    observer.observe(list.current);
    const letGo = () => {
      observer.disconnect();
      cancelTimer();
      scroller.removeEventListener('wheel', letGo);
      release.current = null;
    };
    const cancelTimer = holdFor(letGo, CLOSING_MS);
    scroller.addEventListener('wheel', letGo, { passive: true });
    release.current = letGo;
  }, [list]);
}
