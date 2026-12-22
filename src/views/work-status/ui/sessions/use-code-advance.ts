import { useLayoutEffect, useState, type RefObject } from 'react';

/** The code face's own widths at body and label size, for a page whose fonts are not measured yet. */
const UNMEASURED = { body: 7.8, label: 6.9 };
export const PROBE = '0'.repeat(40);

/** The width, before the page's zoom, of one character in each of the two probe lines, each `PROBE` in the code face; measured again when its font arrives. */
export function useCodeAdvance(body: RefObject<HTMLElement | null>, label: RefObject<HTMLElement | null>): { body: number; label: number } {
  const [advance, setAdvance] = useState(UNMEASURED);
  useLayoutEffect(() => {
    let here = true;
    const measure = () => {
      if (!here) return;
      const of = (probe: RefObject<HTMLElement | null>) => (probe.current?.offsetWidth ?? 0) / PROBE.length;
      const next = { body: of(body), label: of(label) };
      if (next.body > 0 && next.label > 0) setAdvance(now => (now.body === next.body && now.label === next.label ? now : next));
    };
    measure();
    void document.fonts?.ready.then(measure);
    return () => {
      here = false;
    };
  }, [body, label]);
  return advance;
}
