import { useLayoutEffect, useRef, type RefObject } from 'react';

import { MOTION } from '@/shared/motion';

/** Never from nothing: a frame without a document reads as a fault. */
const FIRST_SEEN_AT = 0.3;
const COMES_IN: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: `cubic-bezier(${MOTION.settle.ease.join(', ')})` };

/** The next question fades into `pane` where the list moved on by itself; one a person chose is there at once. */
export function useNextQuestionFade(pane: RefObject<HTMLElement | null>, asked: string | null, arrangement: string): void {
  const stood = useRef({ asked, arrangement });
  useLayoutEffect(() => {
    const before = stood.current;
    stood.current = { asked, arrangement };
    if (before.asked === asked || before.arrangement === arrangement || before.asked === null) return;
    const question = pane.current?.firstElementChild;
    if (typeof question?.animate === 'function') question.animate([{ opacity: FIRST_SEEN_AT }, { opacity: 1 }], COMES_IN);
  }, [pane, asked, arrangement]);
}
