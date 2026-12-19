import { useEffect, useRef, type RefObject } from "react";
import type { FlatDialFrameProps } from "../../loop/topology-loop-contract";
import { nextLensView, type MapLensMark } from "./lens-view";

export interface LensMarksInput {
  lensMarks: readonly MapLensMark[] | null;
  flatDialRef: RefObject<Pick<FlatDialFrameProps, "lens">>;
  /** The concepts the spotlight fit frames while the lens is open: its ranked ones. */
  lensFitIdsRef: RefObject<ReadonlySet<string> | null>;
  lastActiveMsRef: RefObject<number>;
  reducedMotionRef: RefObject<boolean>;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
  pendingSpotlightFitRef: RefObject<boolean>;
}

/**
 * Hands the lens's marks to the frames through the dial props and wakes the loop for its dim. Opening
 * it frames its ranked concepts once, as soon as any is ranked (counting may finish after it opens),
 * never again while it stays open: a replay re-ranks every step and must not move the camera.
 */
export function useLensMarks({ lensMarks, flatDialRef, lensFitIdsRef, lastActiveMsRef, reducedMotionRef, runSpotlightFitRef, pendingSpotlightFitRef }: LensMarksInput): void {
  const fittedRef = useRef(false);
  useEffect(() => {
    const dial = flatDialRef.current;
    const now = performance.now();
    dial.lens = nextLensView(dial.lens, lensMarks, now, reducedMotionRef.current);
    lastActiveMsRef.current = now;
    lensFitIdsRef.current = dial.lens?.on ? dial.lens.rankedIds : null;
    if (lensMarks === null) {
      fittedRef.current = false;
      return;
    }
    if (fittedRef.current || lensFitIdsRef.current === null || lensFitIdsRef.current.size === 0) return;
    fittedRef.current = true;
    if (!(runSpotlightFitRef.current?.() ?? false)) pendingSpotlightFitRef.current = true;
  }, [lensMarks, flatDialRef, lensFitIdsRef, lastActiveMsRef, reducedMotionRef, runSpotlightFitRef, pendingSpotlightFitRef]);
}
