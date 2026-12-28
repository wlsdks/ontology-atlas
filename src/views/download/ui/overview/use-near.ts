import { useEffect, useState, type RefObject } from 'react';
import { scrollParent } from '@/shared/lib/list-rows/use-windowed-rows';

/** How far beyond the screen a part may be and still be fetched: about one more screen. */
const AHEAD = '100% 0px';

/** Turns true once the element comes near the screen, and stays so. */
export function useNear(target: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (!element || near) return;
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), {
      // A margin counts only from the element that scrolls, and the page scrolls inside its frame.
      root: scrollParent(element),
      rootMargin: AHEAD,
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, [near, target]);
  return near;
}
