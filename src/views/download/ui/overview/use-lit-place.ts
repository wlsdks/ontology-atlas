import { useEffect, useRef, useState } from 'react';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import type { PlaceId } from './places';

/** How far down the window the line runs that a place must cross to be the one in view. */
const LINE = 0.45;

/**
 * The place now in view, and what a press on its link does. Nothing is lit before the page's code runs.
 * Two places in one row take turns by half their height, unless a link asked for one of them.
 */
export function useLitPlace(ids: readonly PlaceId[]): { lit: PlaceId | null; choose: (id: PlaceId) => void } {
  const [lit, setLit] = useState<PlaceId | null>(null);
  const asked = useRef<string | null>(null);

  useEffect(() => {
    asked.current = location.hash.slice(1) || null;
    const look = () => {
      const line = innerHeight * LINE;
      const boxes = ids.map((id) => document.getElementById(id)!.getBoundingClientRect());
      const last = Math.max(boxes.findLastIndex(({ top }) => top < line), 0);
      const row = ids.filter((_, index) => boxes[index]!.top === boxes[last]!.top);
      const { top, height } = boxes[last]!;
      const wanted = row.find((id) => id === asked.current);
      if (!wanted) asked.current = null;
      const turn = Math.min(Math.floor(((line - top) / height) * row.length), row.length - 1);
      setLit(wanted ?? row[Math.max(turn, 0)]!);
    };
    const looks = createFrameLoop(look);
    const request = () => looks.request();
    look();
    // The page scrolls inside its frame, and a scroll does not bubble.
    document.addEventListener('scroll', request, { capture: true, passive: true });
    addEventListener('resize', request);
    return () => {
      looks.stop();
      document.removeEventListener('scroll', request, { capture: true });
      removeEventListener('resize', request);
    };
  }, [ids]);

  return {
    lit,
    choose: (id) => {
      asked.current = id;
      setLit(id);
    },
  };
}
