import { useEffect, useState, type RefObject } from "react";

import { deadline } from "@/shared/lib/scheduling/delays";
import { yieldToFrame } from "@/shared/lib/scheduling/yield-to-frame";

import { DOCK_SETTLE_FALLBACK_MS } from "./dock-settle";

/**
 * Whether an open dock stands still. The movement starts after the commit that opens it, so it is looked for a
 * turn later; a window behind another draws no movement in WebKit, so a deadline settles the dock too.
 */
export function useDockSettled(open: boolean, moverRef: RefObject<HTMLElement | null>): boolean {
  const [settled, setSettled] = useState(false);
  if (!open && settled) setSettled(false);
  useEffect(() => {
    if (!open) return undefined;
    let isCurrent = true;
    const settle = () => {
      if (isCurrent) setSettled(true);
    };
    const withdraw = deadline(settle, DOCK_SETTLE_FALLBACK_MS);
    void yieldToFrame().then(() => {
      const comingIn = moverRef.current?.getAnimations?.().find((animation) => animation.playState === "running");
      if (comingIn) comingIn.addEventListener("finish", settle);
      else settle();
    });
    return () => {
      isCurrent = false;
      withdraw();
    };
  }, [moverRef, open]);
  return settled;
}
