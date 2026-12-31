import { useEffect } from 'react';

import { deadline } from '@/shared/lib/scheduling/delays';
import { hasKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

/** The document is drawn a moment after its question; past this its place is the person's. */
const DRAWN_WITHIN_MS = 4_000;
const PERSON_MOVES = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

/** Brings the first words the question is about into view, once, where the person has not been in this text before. */
export function useAskedWordsInView(key: string, isAsked: boolean) {
  useEffect(() => {
    const text = document.querySelector<HTMLElement>('[data-testid="review-text"]');
    if (!isAsked || !text || hasKeptScroll(key) || hasKeptScroll(`${key}:text`)) return;
    const show = () => {
      const words = text.querySelector<HTMLElement>('[data-edited], [data-cited]');
      if (!words) return;
      stop();
      words.scrollIntoView?.({ block: 'nearest' });
    };
    const drawn = new MutationObserver(show);
    const stop = () => {
      drawn.disconnect();
      cancelWindow();
      for (const type of PERSON_MOVES) window.removeEventListener(type, stop);
    };
    const cancelWindow = deadline(stop, DRAWN_WITHIN_MS);
    for (const type of PERSON_MOVES) window.addEventListener(type, stop, { passive: true });
    drawn.observe(text, { childList: true, subtree: true });
    show();
    return stop;
  }, [isAsked, key]);
}
