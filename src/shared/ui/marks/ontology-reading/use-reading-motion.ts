import { useEffect, useRef } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

export type ReadingMotion = 'running' | 'paused' | 'still';

/**
 * Runs the loop only while the mark is on screen in a visible tab, by writing
 * `data-reading-motion` on the element directly so a pause never re-renders. Without a visibility
 * observer it rests on its still frame rather than run a loop it cannot stop off screen.
 */
export function useReadingMotion<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const mark = ref.current;
    if (!mark || reducedMotion) return;
    if (typeof IntersectionObserver === 'undefined') {
      mark.dataset.readingMotion = 'still';
      return;
    }
    let intersecting = true;
    const update = () => {
      mark.dataset.readingMotion = !document.hidden && intersecting ? 'running' : 'paused';
    };
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry?.isIntersecting === true;
      update();
    });
    observer.observe(mark);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [reducedMotion]);

  const initial: ReadingMotion = reducedMotion ? 'still' : 'running';
  return { ref, initial };
}
