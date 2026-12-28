import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { PROBE } from '../../sessions/use-code-advance';

/** Letters a line holds before it was measured. */
const UNMEASURED = 80;

/** How many letters of `probe`, which holds `PROBE`, stand across `box` beside `besidePx` of other things. */
export function useLettersAcross<T extends HTMLElement>(besidePx: number): { box: RefObject<T | null>; probe: RefObject<HTMLSpanElement | null>; letters: number } {
  const box = useRef<T>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [letters, setLetters] = useState(UNMEASURED);
  useLayoutEffect(() => {
    const [element, line] = [box.current, probe.current];
    if (!element || !line || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (line.offsetWidth > 0) setLetters(Math.max(1, Math.floor(((element.clientWidth - besidePx) * PROBE.length) / line.offsetWidth)));
    };
    measure();
    // The probe too: it grows when its font arrives.
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    resized.observe(line);
    return () => resized.disconnect();
  }, [besidePx]);
  return { box, probe, letters };
}
