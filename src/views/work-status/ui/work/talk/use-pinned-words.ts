import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

import type { TalkGroup } from '../../../model/talk/talk-rows';

const elementsIn = (column: HTMLElement) => [...column.querySelectorAll<HTMLElement>(':scope > [data-talk-group]')];

/** The turn that reaches over the top edge, once the message it began with is out of sight. */
export function usePinnedWords(scrollerRef: RefObject<HTMLElement | null>, columnRef: RefObject<HTMLElement | null>, groups: readonly TalkGroup[], hasEarlier: boolean) {
  const [id, setId] = useState<string | null>(null);
  const look = useCallback(() => {
    const [scroller, column] = [scrollerRef.current, columnRef.current];
    if (!scroller || !column || scroller.clientHeight === 0) return;
    const edge = scroller.getBoundingClientRect().top;
    const elements = elementsIn(column);
    // The turns stand one under the other, so half of those left are ruled out at each look.
    let [low, high] = [0, elements.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (elements[middle]!.getBoundingClientRect().top <= edge) low = middle + 1;
      else high = middle;
    }
    const over = elements[low - 1];
    const opening = over?.firstElementChild;
    setId(over && opening && opening.getBoundingClientRect().bottom <= edge ? over.dataset.talkGroup! : null);
  }, [scrollerRef, columnRef]);
  useLayoutEffect(look, [look, groups]);
  const at = groups.findIndex((group) => group.id === id);
  // The first message of all stands in the task's name.
  const group = at > 0 || (at === 0 && hasEarlier) ? groups[at]! : null;
  return { look, pinned: group?.opening ? { id: group.id, words: group.opening } : null };
}
