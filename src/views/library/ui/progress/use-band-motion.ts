import { useLayoutEffect, useRef } from "react";

import { createFrameLoop } from "@/shared/lib/scheduling/frame-loop";

import { BandMotion } from "./band-motion";

/** Drives `draw` with values that follow each change of `targets`; the first ones, and all of them under reduced motion, are drawn at once. */
export function useBandMotion(targets: readonly number[], reduced: boolean, draw: (positions: readonly number[]) => void): void {
  const motionRef = useRef<BandMotion | null>(null);
  const drawRef = useRef(draw);
  useLayoutEffect(() => {
    drawRef.current = draw;
  });
  const key = targets.join(",");

  useLayoutEffect(() => {
    const values = key === "" ? [] : key.split(",").map(Number);
    const isFirst = motionRef.current?.size !== values.length;
    const motion = isFirst || !motionRef.current ? new BandMotion(values.length) : motionRef.current;
    motionRef.current = motion;
    motion.set(values, isFirst || reduced ? "instant" : "follow");
    let last: number | null = null;
    const loop = createFrameLoop((now) => {
      const moving = motion.advance(last === null ? 0 : (now - last) / 1000);
      last = now;
      drawRef.current(motion.positions);
      return moving;
    });
    const moving = motion.advance(0);
    drawRef.current(motion.positions);
    if (moving) loop.request();
    return loop.stop;
  }, [key, reduced]);
}
