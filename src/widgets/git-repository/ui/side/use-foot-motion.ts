import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion/tokens";

const linesOf = (foot: HTMLElement | null) => [...(foot?.querySelectorAll<HTMLElement>("[data-foot-head]") ?? [])];

/** Slides the sections of the foot from where they stood at a press to their new place. The answer is told before each such press. */
export function useFootMotion(footRef: RefObject<HTMLElement | null>): () => void {
  const isReduced = usePrefersReducedMotion();
  const stood = useRef<Map<HTMLElement, number> | null>(null);
  useLayoutEffect(() => {
    const before = stood.current;
    stood.current = null;
    if (before === null || isReduced) return;
    for (const line of linesOf(footRef.current)) {
      const from = (before.get(line) ?? 0) - line.getBoundingClientRect().top;
      if (before.has(line) && Math.abs(from) > 0.5) line.animate?.([{ translate: `0 ${from}px` }, { translate: "0 0" }], { duration: MOTION.base.duration * 1_000, easing: `cubic-bezier(${MOTION.base.ease.join(", ")})` });
    }
  });
  return useCallback(() => {
    stood.current = new Map(linesOf(footRef.current).map((line) => [line, line.getBoundingClientRect().top]));
  }, [footRef]);
}
