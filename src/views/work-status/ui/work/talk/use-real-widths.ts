import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { WIDE } from '../../../model/talk/line-of-work';
import { DEFAULT_ROOT_FONT_PX, rootFontPx } from '@/shared/ui/tokens/root-font-size';

interface Widths {
  /** As wide as the line may be here. */
  wide: number;
  words: readonly number[];
}

/** How wide the line may be, and how wide each of the words in `rulerRef` stands. They are measured again with the page, its letters and the words. */
export function useRealWidths(words: readonly string[]): Widths & { figureRef: RefObject<HTMLSpanElement | null>; rulerRef: RefObject<HTMLSpanElement | null> } {
  const figureRef = useRef<HTMLSpanElement>(null);
  const rulerRef = useRef<HTMLSpanElement>(null);
  const [widths, setWidths] = useState<Widths>({ wide: WIDE, words: [] });
  const all = words.join('\n');
  useLayoutEffect(() => {
    const [figure, ruler] = [figureRef.current, rulerRef.current];
    if (!figure || !ruler) return undefined;
    const measure = () => {
      const most = (WIDE * rootFontPx()) / DEFAULT_ROOT_FONT_PX;
      // A page that is not on the screen has no widths: what was measured stays.
      if (figure.clientWidth === 0) return;
      const now: Widths = { wide: Math.min(most, figure.clientWidth), words: [...ruler.children].map((word) => word.getBoundingClientRect().width) };
      setWidths((before) => (before.wide === now.wide && before.words.length === now.words.length && before.words.every((width, at) => width === now.words[at]) ? before : now));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(figure);
    observer.observe(ruler);
    return () => observer.disconnect();
  }, [all]);
  return { ...widths, figureRef, rulerRef };
}
