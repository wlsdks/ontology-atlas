import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * Whether the box in `ref` hides part of what Allow would approve: a line past its last, or a word
 * wider than it. Measured again when its size or text changes.
 */
export function useHidesPart<T extends HTMLElement>(): [ref: RefObject<T | null>, hides: boolean] {
  const ref = useRef<T>(null);
  const [hides, setHides] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => setHides(box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1);
    measure();
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resized?.observe(box);
    const rewritten = new MutationObserver(measure);
    rewritten.observe(box, { childList: true, subtree: true, characterData: true });
    return () => {
      resized?.disconnect();
      rewritten.disconnect();
    };
  }, []);
  return [ref, hides];
}
