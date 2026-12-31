import type { Point } from "../../../../dial/dial-shapes";
import { gapToCurve } from "./line-scene";
import type { MapLensLine } from "./line-set";
import type { LensLinePlan } from "./plan-lines";

/** A line under a press or the pointer. */
export interface LineHit {
  line: MapLensLine;
  key: string;
}

/** The number at `point`, the one painted last where two share it. */
export function numberAt({ numbers }: Pick<LensLinePlan, "numbers">, { x, y }: Point): LineHit | null {
  return numbers.findLast(({ press }) => x >= press.minX && x <= press.maxX && y >= press.minY && y <= press.maxY) ?? null;
}

/** The line nearest `point` within `reach`. A stub's dashes answer nothing: only its number does. */
export function lineAt({ curves }: Pick<LensLinePlan, "curves">, point: Point, reach: number): LineHit | null {
  let nearest: LineHit | null = null;
  let least = reach;
  for (const curve of curves) {
    const gap = gapToCurve(curve.path, point, reach);
    if (gap <= least) [nearest, least] = [curve, gap];
  }
  return nearest;
}
