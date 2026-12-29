import { useLayoutEffect, useState } from 'react';

import type { Point } from '../model/body';
import { LEDGE_FEET } from './ledge-place';

/** Words are a little taller than he is; this much higher they end over the ledge. */
const WORDS_CLEAR_PX = 4;

/**
 * Where his feet were in the window when `isAsked` became true. What stands beside him then keeps that
 * place while he walks on, so its buttons do not run from the hand, and goes with the page's scroll.
 */
export function useFeetOnLedge(door: HTMLElement | null, isAsked: boolean): Point | null {
  const [feet, setFeet] = useState<Point | null>(null);
  useLayoutEffect(() => {
    if (!door || !isAsked) return undefined;
    const ledge = door.parentElement!.parentElement!;
    const at = door.getBoundingClientRect();
    const from = ledge.getBoundingClientRect();
    const put = () => {
      const now = ledge.getBoundingClientRect();
      setFeet({ x: Math.round(at.left + now.left - from.left) + LEDGE_FEET.x, y: Math.round(at.top + now.top - from.top) + LEDGE_FEET.y - WORDS_CLEAR_PX });
    };
    put();
    window.addEventListener('scroll', put, { capture: true, passive: true });
    window.addEventListener('resize', put);
    return () => {
      window.removeEventListener('scroll', put, { capture: true });
      window.removeEventListener('resize', put);
    };
  }, [door, isAsked]);
  return door ? feet : null;
}
