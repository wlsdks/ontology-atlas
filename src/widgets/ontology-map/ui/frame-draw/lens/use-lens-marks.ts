import { useEffect, useRef, type RefObject } from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { FlatDialFrameProps } from "../../loop/topology-loop-contract";
import { nextLensView, withLensSelection, type MapLensMark } from "./lens-view";

export interface LensMarksInput {
  /** What the person asked the lens to show, null while nothing: each new value frames its ranked concepts once. */
  lensAsk: string | null;
  lensMarks: readonly MapLensMark[] | null;
  /** The counted concept the lens has selected (`OntologyMapProps.lensSelectedId`). */
  lensSelectedId: string | null;
  flatDialRef: RefObject<Pick<FlatDialFrameProps, "lens">>;
  /** The concepts the spotlight fit frames while the lens is open: its ranked ones. */
  lensFitIdsRef: RefObject<ReadonlySet<string> | null>;
  /** Every concept the lens lights, which its fit keeps out from under the list. */
  lensLitIdsRef: RefObject<ReadonlySet<string> | null>;
  userDrivenCameraRef: RefObject<boolean>;
  /** Raised by every pan and zoom of the person's. */
  cameraGestureRevisionRef: RefObject<number>;
  lastActiveMsRef: RefObject<number>;
  reducedMotionRef: RefObject<boolean>;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
  pendingSpotlightFitRef: RefObject<boolean>;
}

/**
 * Hands the lens's marks to the frames through the dial props and wakes the loop for its dim. Opening
 * it frames its ranked concepts once, as soon as any is ranked (counting may finish after it opens),
 * never again while it stays open: a replay re-ranks every step and must not move the camera. A
 * person who moved the map since it opened, or who came back to where they left it, keeps their view.
 */
export function useLensMarks({ lensAsk, lensMarks, lensSelectedId, flatDialRef, lensFitIdsRef, lensLitIdsRef, lastActiveMsRef, reducedMotionRef, runSpotlightFitRef, pendingSpotlightFitRef, userDrivenCameraRef, cameraGestureRevisionRef }: LensMarksInput): void {
  const fittedRef = useRef(false);
  const mountedRef = useRef(false);
  const openedAtGestureRef = useRef<number | null>(null);
  useEffect(() => {
    const cameBack = !mountedRef.current && userDrivenCameraRef.current;
    mountedRef.current = true;
    fittedRef.current = lensAsk !== null && cameBack;
    openedAtGestureRef.current = lensAsk !== null ? cameraGestureRevisionRef.current : null;
  }, [lensAsk, cameraGestureRevisionRef, userDrivenCameraRef]);
  const selectedRef = useRef(lensSelectedId);
  useEffect(() => {
    selectedRef.current = lensSelectedId;
    const dial = flatDialRef.current;
    const next = withLensSelection(dial.lens, lensSelectedId);
    if (next === dial.lens) return;
    dial.lens = next;
    lastActiveMsRef.current = performance.now();
  }, [lensSelectedId, flatDialRef, lastActiveMsRef]);
  useEffect(() => {
    const dial = flatDialRef.current;
    const now = performance.now();
    dial.lens = withLensSelection(nextLensView(dial.lens, lensMarks, now, reducedMotionRef.current), selectedRef.current);
    lastActiveMsRef.current = now;
    lensFitIdsRef.current = dial.lens?.on ? dial.lens.rankedIds : null;
    lensLitIdsRef.current = dial.lens?.on ? new Set(dial.lens.marks.keys()) : null;
  }, [lensMarks, flatDialRef, lensFitIdsRef, lensLitIdsRef, lastActiveMsRef, reducedMotionRef]);
  useEffect(() => {
    if (fittedRef.current || lensFitIdsRef.current === null || lensFitIdsRef.current.size === 0) return;
    fittedRef.current = true;
    if (openedAtGestureRef.current !== cameraGestureRevisionRef.current) return;
    if (!(runSpotlightFitRef.current?.() ?? false)) pendingSpotlightFitRef.current = true;
  }, [lensAsk, lensMarks, cameraGestureRevisionRef, lensFitIdsRef, runSpotlightFitRef, pendingSpotlightFitRef]);
}

/**
 * Opening the list of visits frames the concepts the person walked, once: the numbers in the list are
 * the numbers on the map. The camera's earlier place is owed back when it closes (`useBorrowedCamera`).
 */
export function useVisitsFit({ visitsOpen, visitedTrail, lensFitIdsRef, runSpotlightFitRef, pendingSpotlightFitRef }: {
  visitsOpen: boolean;
  visitedTrail: readonly string[];
} & Pick<LensMarksInput, "lensFitIdsRef" | "runSpotlightFitRef" | "pendingSpotlightFitRef">): void {
  const visitedRef = useLatestRef(visitedTrail);
  useEffect(() => {
    if (!visitsOpen) return undefined;
    const visited = new Set(visitedRef.current);
    lensFitIdsRef.current = visited;
    if (!(runSpotlightFitRef.current?.() ?? false)) pendingSpotlightFitRef.current = true;
    return () => {
      if (lensFitIdsRef.current === visited) lensFitIdsRef.current = null;
    };
  }, [visitsOpen, visitedRef, lensFitIdsRef, runSpotlightFitRef, pendingSpotlightFitRef]);
}
