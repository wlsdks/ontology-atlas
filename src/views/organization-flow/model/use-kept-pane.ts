import { useCallback, type RefObject } from 'react';

import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

/**
 * `useKeptScroll` for the drawing's pane, which also moves sideways: a wide process comes back at the
 * columns the person was reading. The drawing is as wide at its first paint as it will be scrolled.
 */
export function useKeptPane(key: string | null, paneRef: RefObject<HTMLDivElement | null>): (node: HTMLDivElement | null) => () => void {
  const sideways = useCallback((node: HTMLDivElement | null) => {
    paneRef.current = node;
    if (!node || key === null) return undefined;
    const memory = `scroll-left:${key}`;
    node.scrollLeft = readArrivalMemory<number>(memory) ?? 0;
    const keep = () => writeArrivalMemory(memory, node.scrollLeft);
    node.addEventListener('scroll', keep, { passive: true });
    return () => {
      node.removeEventListener('scroll', keep);
      paneRef.current = null;
    };
  }, [key, paneRef]);
  return useKeptScroll(key, sideways);
}
