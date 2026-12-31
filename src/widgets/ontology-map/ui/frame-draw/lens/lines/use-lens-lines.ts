import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { FlatDialFrameProps } from "../../../loop/topology-loop-contract";
import type { MapLensMark } from "../lens-view";
import { lineEndMarks, lineKey, nextLineSet, pointAtLine, withChosenLine, type LensLineSet, type LineSight, type MapLensLine } from "./line-set";
import { forgetLinePlan } from "./lines-frame";

/** The marks the lens draws with: the ends of its lines while it draws lines, else its own counts. */
export function useLineEndMarks(lensLines: readonly MapLensLine[] | null, lensMarks: readonly MapLensMark[] | null): readonly MapLensMark[] | null {
  const ends = useMemo(() => lensLines && lineEndMarks(lensLines), [lensLines]);
  return ends ?? lensMarks;
}

/** Hands the lens's lines to the frames. It runs after `useLensMarks`, which opens the lens on the lines' ends. */
export function useLensLines({ lensLines, chosenLensLine, pointedLensLine, onLensStands, lineSightRef, flatDialRef, lastActiveMsRef }: {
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
    if (lensLines === null || dial.lens === null) return undefined;
    setRef.current = nextLineSet(setRef.current, lensLines, chosenRef.current, {
      now: performance.now(), wake: () => { lastActiveMsRef.current = performance.now(); }, tellStands: (stands) => tellRef.current?.(stands), sight: lineSightRef.current,
    });
    dial.lens = { ...dial.lens, lines: setRef.current };
    return forgetLinePlan;
  }, [lensLines, lineSightRef, tellRef, flatDialRef, lastActiveMsRef]);
  useEffect(() => {
    if (lensLines === null) setRef.current = null;
  }, [lensLines]);
  useEffect(() => {
    chosenRef.current = chosenLensLine;
    const dial = flatDialRef.current;
    if (setRef.current === null || dial.lens === null) return;
    const next = withChosenLine(setRef.current, chosenLensLine);
    if (next === setRef.current) return;
    setRef.current = next;
    dial.lens = { ...dial.lens, lines: next };
    lastActiveMsRef.current = performance.now();
  }, [chosenLensLine, lensLines, flatDialRef, lastActiveMsRef]);
  useEffect(() => {
    if (setRef.current) pointAtLine(setRef.current, pointedLensLine && lineKey(pointedLensLine));
  }, [pointedLensLine, lensLines]);
}
