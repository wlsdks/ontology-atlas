import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { FlatDialFrameProps } from "../../loop/topology-loop-contract";
import type { LineDrawing } from "./line-drawing";
import type { MapLensMark } from "./lens-view";
import type { LensLineSet, LineSight, MapLensLine } from "./lines/line-set";

/** The marks the lens draws with: the ends of its lines while it draws lines, else its own counts. */
export function useLineEndMarks(drawing: LineDrawing | null, lensLines: readonly MapLensLine[] | null, lensMarks: readonly MapLensMark[] | null): readonly MapLensMark[] | null {
  const ends = useMemo(() => drawing && lensLines && drawing.lineEndMarks(lensLines), [drawing, lensLines]);
  return ends ?? lensMarks;
}

/** Hands the lens's lines to the frames, once the code that draws them is here. It runs after `useLensMarks`, which opens the lens on the lines' ends. */
export function useLensLines({ drawing, lensLines, chosenLensLine, pointedLensLine, onLensStands, lineSightRef, flatDialRef, lastActiveMsRef }: {
  drawing: LineDrawing | null;
  lensLines: readonly MapLensLine[] | null;
  chosenLensLine: MapLensLine | null;
  pointedLensLine: MapLensLine | null;
  onLensStands: ((stands: ReadonlyMap<string, string>) => void) | undefined;
  lineSightRef: RefObject<LineSight>;
  flatDialRef: RefObject<Pick<FlatDialFrameProps, "lens">>;
  lastActiveMsRef: RefObject<number>;
}): void {
  const setRef = useRef<LensLineSet | null>(null);
  const chosenRef = useRef(chosenLensLine);
  const tellRef = useLatestRef(onLensStands);
  useEffect(() => {
    const dial = flatDialRef.current;
    if (drawing === null || lensLines === null || dial.lens === null) return undefined;
    setRef.current = drawing.nextLineSet(setRef.current, lensLines, chosenRef.current, {
      now: performance.now(), wake: () => { lastActiveMsRef.current = performance.now(); }, tellStands: (stands) => tellRef.current?.(stands), sight: lineSightRef.current,
    });
    dial.lens = { ...dial.lens, lines: setRef.current };
    return drawing.forgetLinePlan;
  }, [drawing, lensLines, lineSightRef, tellRef, flatDialRef, lastActiveMsRef]);
  useEffect(() => {
    if (lensLines === null) setRef.current = null;
  }, [lensLines]);
  useEffect(() => {
    chosenRef.current = chosenLensLine;
    const dial = flatDialRef.current;
    if (drawing === null || setRef.current === null || dial.lens === null) return;
    const next = drawing.withChosenLine(setRef.current, chosenLensLine);
    if (next === setRef.current) return;
    setRef.current = next;
    dial.lens = { ...dial.lens, lines: next };
    lastActiveMsRef.current = performance.now();
  }, [drawing, chosenLensLine, lensLines, flatDialRef, lastActiveMsRef]);
  useEffect(() => {
    if (drawing && setRef.current) drawing.pointAtLine(setRef.current, pointedLensLine && drawing.lineKey(pointedLensLine));
  }, [drawing, pointedLensLine, lensLines]);
}
