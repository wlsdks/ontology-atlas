import { useEffect, useRef, type RefObject } from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { FlatDialFrameProps } from "../../loop/topology-loop-contract";
import { nextLensView, withLensSelection, type MapLensMark, type MapLensView } from "./lens-view";
import type { LineSight } from "./lines/line-set";

export interface LensMarksInput {
  /** What the person asked the lens to show, null while nothing: each new value frames its ranked concepts once. */
  lensAsk: string | null;
  /** The concepts a new `lensAsk` frames instead of all the ranked ones. */
  lensFit: readonly string[] | null;
  /** Every concept of the map, for a lens whose lone ranked concept is framed in the whole map; null for one that frames it alone. */
  wholeMap: (() => ReadonlySet<string>) | null;
  lineSightRef: RefObject<LineSight>;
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

/** What the camera frames for all the lens ranks: one concept alone would stand in an empty map, so where the lens has a `wholeMap` that is framed. */
function framedForAll({ rankedIds }: MapLensView, wholeMap: LensMarksInput["wholeMap"]): ReadonlySet<string> {
  return wholeMap !== null && rankedIds.size < 2 ? wholeMap() : rankedIds;
}

/** What an ask still owes the camera: to frame what it asks for, or only to bring it into sight. */
type OwedFit = "frame" | "bring-in" | null;

/**
 * Hands the lens's marks to the frames through the dial props and wakes the loop for its dim. Opening
 * it frames its ranked concepts once, as soon as any is ranked (counting may finish after it opens),
 * never again while it stays open: a replay re-ranks every step and must not move the camera. A
 * person who moved the map since it opened, or who came back to where they left it, keeps their view.
 * An ask for some concepts alone, put to a lens that has framed or to a map come back to, moves the
 * camera only where they are out of sight.
 */
export function useLensMarks({ lensAsk, lensFit, wholeMap, lineSightRef, lensMarks, lensSelectedId, flatDialRef, lensFitIdsRef, lensLitIdsRef, lastActiveMsRef, reducedMotionRef, runSpotlightFitRef, pendingSpotlightFitRef, userDrivenCameraRef, cameraGestureRevisionRef }: LensMarksInput): void {
  const owedRef = useRef<OwedFit>(null);
  const mountedRef = useRef(false);
  const askedRef = useRef<string | null>(null);
  const openedAtGestureRef = useRef<number | null>(null);
  const lensFitRef = useLatestRef(lensFit);
  /**
   * The concepts the camera framed alone or found in sight, which it keeps to as the room beside it changes. One
   * concept alone would stand in an empty map, so all of them are framed for it.
   */
  const framedRef = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const cameBack = !mountedRef.current && userDrivenCameraRef.current;
    const hasFramed = askedRef.current !== null && owedRef.current === null;
    mountedRef.current = true;
    askedRef.current = lensAsk;
    lineSightRef.current.wanted = null;
    owedRef.current = lensAsk === null ? null : cameBack || (hasFramed && lensFitRef.current !== null) ? "bring-in" : "frame";
    if (lensAsk === null) framedRef.current = null;
    openedAtGestureRef.current = lensAsk !== null ? cameraGestureRevisionRef.current : null;
  }, [lensAsk, lensFitRef, lineSightRef, cameraGestureRevisionRef, userDrivenCameraRef]);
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
    lensFitIdsRef.current = dial.lens?.on ? framedRef.current ?? framedForAll(dial.lens, wholeMap) : null;
    lensLitIdsRef.current = dial.lens?.on ? framedRef.current ?? new Set(dial.lens.marks.keys()) : null;
  }, [lensMarks, wholeMap, flatDialRef, lensFitIdsRef, lensLitIdsRef, lastActiveMsRef, reducedMotionRef]);
  useEffect(() => {
    const view = flatDialRef.current.lens;
    const owed = owedRef.current;
    if (owed === null || !view?.on || view.rankedIds.size === 0) return;
    const ends = lensFitRef.current;
    owedRef.current = null;
    const isMoved = () => openedAtGestureRef.current !== cameraGestureRevisionRef.current;
    const keepTo = () => {
      framedRef.current = ends && ends.length > 1 ? new Set(ends) : null;
      lensFitIdsRef.current = framedRef.current ?? framedForAll(view, wholeMap);
      lensLitIdsRef.current = framedRef.current ?? new Set(view.marks.keys());
    };
    const frame = () => {
      keepTo();
      if (!(runSpotlightFitRef.current?.() ?? false)) pendingSpotlightFitRef.current = true;
    };
    if (isMoved()) return;
    if (owed === "frame") frame();
    else if (ends !== null) {
      lineSightRef.current.wanted = { ends, show: () => { if (!isMoved()) frame(); }, keep: () => { if (!isMoved()) keepTo(); } };
      lastActiveMsRef.current = performance.now();
    }
  }, [lensAsk, lensMarks, wholeMap, lensFitRef, lineSightRef, flatDialRef, lastActiveMsRef, cameraGestureRevisionRef, lensFitIdsRef, lensLitIdsRef, runSpotlightFitRef, pendingSpotlightFitRef]);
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
