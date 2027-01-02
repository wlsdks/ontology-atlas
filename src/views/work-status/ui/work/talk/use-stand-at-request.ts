import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import type { TalkView } from '@/shared/contract/task-asks';

import type { TalkGroup } from '../../../model/talk/talk-rows';

/** Above a message that the reader is taken to. */
const OVER_A_REQUEST = 12;

const isGrowing = ({ lines }: TalkView): boolean => lines.some(({ body }) => body.kind === 'words' && body.heard.kind === 'growing');

interface Place {
  scrollerRef: RefObject<HTMLElement | null>;
  columnRef: RefObject<HTMLElement | null>;
  talk: TalkView | null;
  newest: TalkGroup | undefined;
  /** It is in the middle now. */
  isShown: boolean;
  /** Takes the reader to a height, and ends the following of the end. */
  standAt: (top: number) => void;
}

/**
 * An answer taller than the view is read from what was asked. `goTo` takes the reader to a turn; `stand` to the newest
 * one where its answer is that tall. As a turn ends it does so by itself, but not under a person who moved in the
 * conversation while it ran or saw its words come.
 */
export function useStandAtRequest({ scrollerRef, columnRef, talk, newest, isShown, standAt }: Place): { goTo: (group: string) => void; stand: () => void } {
  const goTo = useCallback((id: string) => {
    const [scroller, group] = [scrollerRef.current, columnRef.current?.querySelector<HTMLElement>(`[data-talk-group="${CSS.escape(id)}"]`)];
    if (!scroller || !group) return;
    standAt(scroller.scrollTop + group.getBoundingClientRect().top - scroller.getBoundingClientRect().top - OVER_A_REQUEST);
  }, [scrollerRef, columnRef, standAt]);
  const answered = newest?.answer != null && !newest.isOpen ? newest.id : null;
  const stand = useCallback(() => {
    const groups = columnRef.current?.querySelectorAll<HTMLElement>('[data-talk-group]');
    const answer = groups?.[groups.length - 1]?.querySelector<HTMLElement>('[data-answer]');
    if (answered !== null && answer && answer.offsetHeight > (scrollerRef.current?.clientHeight ?? Infinity)) goTo(answered);
  }, [scrollerRef, columnRef, answered, goTo]);

  /** The person moved in it, or read along, since this turn began. */
  const isHeld = useRef(false);
  useEffect(() => {
    const scroller = scrollerRef.current;
    const hold = () => {
      isHeld.current = true;
    };
    const ways = ['wheel', 'pointerdown', 'keydown'] as const;
    for (const way of ways) scroller?.addEventListener(way, hold, { passive: true });
    return () => {
      for (const way of ways) scroller?.removeEventListener(way, hold);
    };
  }, [scrollerRef]);
  useEffect(() => {
    if (talk && isShown && isGrowing(talk) && document.hasFocus()) isHeld.current = true;
  }, [talk, isShown]);
  const turn = newest?.id;
  const ended = useRef({ turn, answered });
  useLayoutEffect(() => {
    if (!isShown) return;
    const before = ended.current;
    ended.current = { turn, answered };
    if (answered !== null && before.answered !== answered && before.turn !== undefined && !isHeld.current) stand();
    if (before.turn !== turn || answered !== null) isHeld.current = false;
  }, [turn, answered, isShown, stand]);
  return { goTo, stand };
}
