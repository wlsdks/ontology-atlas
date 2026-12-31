import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { FlatDialFrameProps } from "../../../loop/topology-loop-contract";
import type { MapLensMark } from "../lens-view";
import { lineEndMarks, nextLineSet, withChosenLine, type LensLineSet, type MapLensLine } from "./line-set";
import { forgetLinePlan } from "./lines-frame";

/** The marks the lens draws with: the ends of its lines while it draws lines, else its own counts. */
export function useLineEndMarks(lensLines: readonly MapLensLine[] | null, lensMarks: readonly MapLensMark[] | null): readonly MapLensMark[] | null {
  const ends = useMemo(() => lensLines && lineEndMarks(lensLines), [lensLines]);
  return ends ?? lensMarks;
}

/** Hands the lens's lines to the frames. It runs after `useLensMarks`, which opens the lens on the lines' ends. */
export function useLensLines({ lensLines, chosenLensLine, flatDialRef, lastActiveMsRef }: {
  lensLines: readonly MapLensLine[] | null;
  chosenLensLine: MapLensLine | null;
  flatDialRef: RefObject<Pick<FlatDialFrameProps, "lens">>;
  lastActiveMsRef: RefObject<number>;
}): void {
  const setRef = useRef<LensLineSet | null>(null);
  const chosenRef = useRef(chosenLensLine);
  useEffect(() => {
    const dial = flatDialRef.current;
    if (lensLines === null || dial.lens === null) return undefined;
    setRef.current = nextLineSet(setRef.current, lensLines, chosenRef.current, {
      now: performance.now(), wake: () => { lastActiveMsRef.current = performance.now(); },
    });
    dial.lens = { ...dial.lens, lines: setRef.current };
    return forgetLinePlan;
  }, [lensLines, flatDialRef, lastActiveMsRef]);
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
}
