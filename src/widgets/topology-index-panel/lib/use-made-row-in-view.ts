import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

/** A concept the person just wrote here and that is chosen for them; a new object for each writing. */
export interface MadeConcept {
  id: string;
}

/**
 * Brings the row of a concept that was just made into view, once for each making and never for any
 * other selection (`docs/features/map/canvas.md`, "opens only when the person opens it"). It waits for
 * the row to be listed and for the pointer to leave the list, and gives way to the person's own scroll.
 * Returns the handlers the scrolling tree carries.
 */
export function useMadeRowInView({
  made, selectedId, rowId, treeRef, showRow,
}: {
  made: MadeConcept | null;
  selectedId: string | null;
  /** The row that stands for the selection: its own, or the closed row that holds it. */
  rowId: string | null;
  treeRef: RefObject<HTMLElement | null>;
  /** Scrolls a row into view by the least; false when the list does not hold it yet. */
  showRow: (rowId: string) => boolean;
}) {
  const settledRef = useRef<MadeConcept | null>(null);
  const waiting = made !== null && made.id === selectedId;
  const show = useCallback(() => {
    if (!waiting || settledRef.current === made || rowId === null) return;
    if (showRow(rowId)) settledRef.current = made;
  }, [waiting, made, rowId, showRow]);
  useLayoutEffect(() => {
    if (!treeRef.current?.matches(":hover")) show();
  }, [show, treeRef]);
  const giveWay = useCallback(() => {
    if (waiting) settledRef.current = made;
  }, [waiting, made]);
  return { onPointerLeave: show, onWheel: giveWay, onTouchMove: giveWay };
}
