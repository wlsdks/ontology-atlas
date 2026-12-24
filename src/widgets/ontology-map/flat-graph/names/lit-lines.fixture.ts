import type { Box } from "../../dial/dial-shapes";
import { LINE_SAMPLES, segmentCrossesBox } from "./lit-lines";

/** Whether any lit line runs through `b`, asking every piece: the answer `lineCrossings` is held to. O(lines × LINE_SAMPLES). */
export function linesCross(polylines: readonly Float64Array[], b: Box): boolean {
  for (const pts of polylines) {
    for (let k = 0; k < LINE_SAMPLES; k += 1) {
      if (segmentCrossesBox(pts[k * 2]!, pts[k * 2 + 1]!, pts[k * 2 + 2]!, pts[k * 2 + 3]!, b)) return true;
    }
  }
  return false;
}
