import { useEffect } from 'react';

import { deadline } from '@/shared/lib/scheduling/delays';
import { hasKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

/** The document is drawn a moment after its question; past this its place is the person's. */
const DRAWN_WITHIN_MS = 4_000;
const PERSON_MOVES = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

const textOf = () => document.querySelector<HTMLElement>('[data-testid="review-text"]');
/** In a narrow pane the text stands in the scroller of the whole question, which opens on its heading. */
const scrollsAlone = (text: HTMLElement) => getComputedStyle(text).overflowY === 'auto';

/** Brings the first paragraph with a proposed change that is below the middle of the text into its middle; past the last, the first one again. */
export function showNextEdit() {
  const text = textOf();
  if (!text) return;
  const edited = [...text.querySelectorAll<HTMLElement>('[data-edited]')];
  const box = text.getBoundingClientRect();
  const middle = scrollsAlone(text) ? box.top + box.height / 2 : window.innerHeight / 2;
  const last = shownLast.get(text);
  const from = last && edited.includes(last) ? edited.indexOf(last) + 1 : Math.max(0, edited.findIndex((block) => block.getBoundingClientRect().top > middle));
  const next = edited[from % edited.length];
  if (!next) return;
  shownLast.set(text, next);
  next.scrollIntoView({ block: 'center' });
}
const shownLast = new WeakMap<HTMLElement, HTMLElement>();

/** Brings the first words the question is about into the middle of the text, once, where the person has not been in it before. */
export function useAskedWordsInView(key: string, isAsked: boolean) {
  useEffect(() => {
    const text = textOf();
    if (!isAsked || !text || !scrollsAlone(text) || hasKeptScroll(key) || hasKeptScroll(`${key}:text`)) return;
    const show = () => {
      const words = text.querySelector<HTMLElement>('[data-edited], [data-cited]');
      if (!words) return;
      stop();
      words.scrollIntoView?.({ block: 'center' });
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
