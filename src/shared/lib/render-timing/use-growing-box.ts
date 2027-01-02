import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion/tokens";

const timing = ({ duration, ease }: (typeof MOTION)["fast" | "settle"]): KeyframeAnimationOptions => ({ duration: duration * 1_000, easing: `cubic-bezier(${ease.join(", ")})` });

/**
 * Grows `box` once from the height it had to the one that what it shows now needs, and fades the new words in. Answers
 * whether it stands still: until then a press lies somewhere else a moment later.
 */
export function useGrowingBox(shown: string): { box: RefObject<HTMLDivElement | null>; words: RefObject<HTMLDivElement | null>; isStill: boolean } {
  const isReduced = usePrefersReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const stood = useRef<{ shown: string; height: number } | null>(null);
  const growth = useRef<Animation | null>(null);
  const [stillAs, setStillAs] = useState(shown);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- each drawing may change the height it grows from, and the state is set once for each `shown`
  useLayoutEffect(() => {
    const grown = box.current;
    if (!grown) return;
    const before = stood.current;
    if (before?.shown === shown) {
      if (growth.current === null) before.height = grown.offsetHeight;
      return;
    }
    const drawn = growth.current ? grown.offsetHeight : before?.height;
    growth.current?.cancel();
    growth.current = null;
    const height = grown.offsetHeight;
    stood.current = { shown, height };
    if (before === null) return;
    words.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], timing(MOTION.fast));
    if (isReduced || drawn === undefined || drawn === height || !grown.animate) {
      setStillAs(shown);
      return;
    }
    growth.current = grown.animate([{ height: `${drawn}px`, overflow: "clip" }, { height: `${height}px`, overflow: "clip" }], timing(MOTION.settle));
    growth.current.onfinish = () => {
      growth.current = null;
      setStillAs(shown);
    };
  });

  return { box, words, isStill: stillAs === shown };
}
