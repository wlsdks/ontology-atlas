import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { MOTION } from "@/shared/motion/tokens";

const FADE_MS = MOTION.fast.duration * 1_000;
export const TIMING = ({ duration, ease }: { duration: number; ease: readonly number[] }): KeyframeAnimationOptions => ({ duration: duration * 1_000, easing: `cubic-bezier(${ease.join(", ")})` });

export interface Line {
  key: React.Key;
  top: number;
}

/**
 * Moves the lines of a list when a person folds or unfolds a part of it: those under it slide to their new
 * place while what it holds fades. `folded` changes with each such press, and with nothing else. Answers
 * the lines that are fading away, where they stood.
 */
export function useFoldMotion<L extends Line>(listRef: RefObject<HTMLElement | null>, drawn: readonly L[], folded: number, { slide = MOTION.base, isNewLate = false, onMoved }: { slide?: (typeof MOTION)["base" | "settle"]; /** What is new waits until the others have made room for it. */ isNewLate?: boolean; /** Told how far over its new place each line starts, by its key. */ onMoved?: (moves: ReadonlyMap<string, number>, lines: readonly L[]) => void } = {}): readonly L[] {
  const isReduced = usePrefersReducedMotion();
  const [leaving, setLeaving] = useState<readonly L[]>([]);
  const stood = useRef({ drawn, folded });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render: where the lines stood is what the next press starts from
  useLayoutEffect(() => {
    const before = stood.current;
    stood.current = { drawn, folded };
    if (before.folded === folded || isReduced) return;
    const topBefore = new Map(before.drawn.map((line) => [String(line.key), line.top]));
    const moves = new Map<string, number>();
    for (const line of drawn) {
      const element = listRef.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(String(line.key))}"]`);
      const from = topBefore.get(String(line.key));
      if (from === undefined) element?.animate?.([{ opacity: 0 }, { opacity: 1 }], isNewLate ? { ...TIMING(MOTION.fast), delay: (slide.duration - MOTION.fast.duration) * 1_000, fill: "backwards" } : TIMING(MOTION.fast));
      else if (from !== line.top) {
        moves.set(String(line.key), from - line.top);
        element?.animate?.([{ translate: `0 ${from - line.top}px` }, { translate: "0 0" }], TIMING(slide));
      }
    }
    onMoved?.(moves, drawn);
    const now = new Set(drawn.map((line) => String(line.key)));
    setLeaving(before.drawn.filter((line) => !now.has(String(line.key))));
  });
  useEffect(() => {
    if (leaving.length === 0) return undefined;
    return holdFor(() => setLeaving([]), FADE_MS);
  }, [leaving]);
  return leaving;
}
