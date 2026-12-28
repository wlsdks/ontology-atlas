import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion/tokens";

const timing = ({ duration, ease }: (typeof MOTION)["fast" | "settle"]): KeyframeAnimationOptions => ({ duration: duration * 1_000, easing: `cubic-bezier(${ease.join(", ")})` });

/**
 * Grows `box` once from the height it had to the one the answer needs, and fades the answer's words in. Answers
 * whether it stands still: until then a press lies somewhere else a moment later.
 */
export function useGrowingAnswer(answer: string): { box: RefObject<HTMLDivElement | null>; words: RefObject<HTMLDivElement | null>; isStill: boolean } {
  const isReduced = usePrefersReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const stood = useRef<{ answer: string; height: number } | null>(null);
  const growth = useRef<Animation | null>(null);
  const [stillAs, setStillAs] = useState(answer);

  useLayoutEffect(() => {
    const grown = box.current;
    if (!grown) return;
    const before = stood.current;
    const drawn = growth.current ? grown.offsetHeight : before?.height;
    growth.current?.cancel();
    growth.current = null;
    const height = grown.offsetHeight;
    stood.current = { answer, height };
    if (before === null || before.answer === answer) return;
    words.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], timing(MOTION.fast));
    if (isReduced || drawn === undefined || drawn === height || !grown.animate) {
      setStillAs(answer);
      return;
    }
    growth.current = grown.animate([{ height: `${drawn}px`, overflow: "clip" }, { height: `${height}px`, overflow: "clip" }], timing(MOTION.settle));
    growth.current.onfinish = () => {
      growth.current = null;
      setStillAs(answer);
    };
  }, [answer, isReduced]);

  return { box, words, isStill: stillAs === answer };
}
