import { useEffect, useState } from "react";

/** The code that places, draws and hits the lens's lines. It comes as lines are first asked for; everything else takes only types from `lines/`. */
export type LineDrawing = typeof import("./lines");

let loaded: LineDrawing | null = null;

/** The code once it is here; null on a map that was given no lines. */
export function lineDrawing(): LineDrawing | null {
  return loaded;
}

export async function loadLineDrawing(): Promise<LineDrawing> {
  loaded = await import("./lines");
  return loaded;
}

/** Brings the code while lines are wanted, and answers it once it is here. A failed load is tried again when lines are wanted next. */
export function useLineDrawing(isWanted: boolean): LineDrawing | null {
  const [drawing, setDrawing] = useState(lineDrawing);
  useEffect(() => {
    if (!isWanted || drawing !== null) return undefined;
    let hasLeft = false;
    loadLineDrawing().then((code) => { if (!hasLeft) setDrawing(code); }, () => {});
    return () => { hasLeft = true; };
  }, [isWanted, drawing]);
  return drawing;
}
