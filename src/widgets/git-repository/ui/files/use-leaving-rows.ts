import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { MOTION } from "@/shared/motion/tokens";

const LEAVE_MS = MOTION.fast.duration * 1_000;
/** Begins once the others have faded, or two names would stand on each other. */
const CLOSE_UP: KeyframeAnimationOptions = {
  delay: LEAVE_MS,
  fill: "backwards",
  duration: MOTION.settle.duration * 1_000,
  easing: `cubic-bezier(${MOTION.settle.ease.join(", ")})`,
};
/** More rows than this leave at once: a long glide would say nothing about any of them. */
const MOST_MOVED = 40;

interface Line {
  key: React.Key;
  top: number;
}

/**
 * The lines that left with the person's own act, for as long as they fade. Those that stay then glide
 * from where they stood, and so does what follows the list, marked `data-closes-up` in the same scroller.
 * `keys` names every row of the list, drawn or not.
 */
export function useLeavingRows<L extends Line>({ listRef, scrollRef, drawn, keys, isActing }: {
  listRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  drawn: readonly L[];
  keys: readonly string[];
  isActing: boolean;
}): readonly L[] {
  const isReduced = usePrefersReducedMotion();
  const [leaving, setLeaving] = useState<readonly L[]>([]);
  const stood = useRef<{ drawn: readonly L[]; keys: readonly string[]; below: readonly number[] }>({ drawn, keys, below: [] });

  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render: where things stood is what the next change starts from, and rows leave only when `keys` changes
  useLayoutEffect(() => {
    const before = stood.current;
    const followers = [...(scrollRef.current?.querySelectorAll<HTMLElement>("[data-closes-up]") ?? [])];
    const below = followers.map((element) => element.getBoundingClientRect().top);
    stood.current = { drawn, keys, below };
    if (before.keys === keys || !isActing || isReduced) return;
    const now = new Set(keys);
    const gone = before.keys.filter((key) => !now.has(key));
    if (gone.length === 0 || gone.length > MOST_MOVED) return;
    const isGone = new Set<React.Key>(gone);
    const topBefore = new Map(before.drawn.map((line) => [String(line.key), line.top]));
    const glide = (element: HTMLElement, by: number) => {
      if (by !== 0) element.animate?.([{ translate: `0 ${by}px` }, { translate: "0 0" }], CLOSE_UP);
    };
    for (const line of drawn) {
      const from = topBefore.get(String(line.key));
      const element = listRef.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(String(line.key))}"]`);
      if (element && from !== undefined) glide(element, from - line.top);
    }
    for (const [index, element] of followers.entries()) glide(element, (before.below[index] ?? below[index]!) - below[index]!);
    setLeaving(before.drawn.filter((line) => isGone.has(line.key)));
  });

  useEffect(() => {
    if (leaving.length === 0) return undefined;
    return holdFor(() => setLeaving([]), LEAVE_MS);
  }, [leaving]);

  return leaving;
}
