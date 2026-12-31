import { describe, expect, it } from "vitest";

import { nextLineSet } from "./lines/line-set";
import { LENS_DIM_MS, LENS_STEP_MS, lensInkOf, lensRamp, nextLensView, stepProgress, type MapLensMark } from "./lens-view";

const REST = 0.3;
const MARKS: MapLensMark[] = [
  { conceptId: "capability:camera", count: 14, rank: 1 },
  { conceptId: "capability:search", count: 9, rank: 2 },
  { conceptId: "capability:sync", count: 1, rank: null },
];

describe("the workarounds lens view", () => {
  it("dims every concept it does not count to the rest alpha once its ramp arrives, and keeps counted ones whole", () => {
    const view = nextLensView(null, MARKS, 0, false)!;
    const ramp = lensRamp(view, LENS_DIM_MS, false);
    expect(ramp).toBe(1);
    expect(lensInkOf(view, ramp, REST, "capability:camera")).toBe(1);
    expect(lensInkOf(view, ramp, REST, "capability:sync")).toBe(1);
    expect(lensInkOf(view, ramp, REST, "domain:map")).toBeCloseTo(REST);
    expect(lensInkOf(view, lensRamp(view, 0, false), REST, "domain:map")).toBe(1);
  });

  it("lights the concept a line's end stands on, though the end itself is folded into it", () => {
    const lines = nextLineSet(null, [{ from: "capability:camera", to: "element:inner", number: 1 }], null, { now: 0, wake: () => {} });
    lines.stands = new Map([["capability:holder", 0]]);
    const view = { ...nextLensView(null, MARKS, 0, false)!, lines };
    expect(lensInkOf(view, 1, REST, "capability:holder")).toBe(1);
    expect(lensInkOf(view, 1, REST, "domain:map")).toBeCloseTo(REST);
  });

  it("dims nothing when it counts nothing", () => {
    const view = nextLensView(null, [], 0, false)!;
    expect(view.on).toBe(true);
    expect(lensInkOf(view, 1, REST, "domain:map")).toBe(1);
  });

  it("frames the ranked concepts only", () => {
    const view = nextLensView(null, MARKS, 0, false)!;
    expect([...view.rankedIds]).toEqual(["capability:camera", "capability:search"]);
  });

  it("lifts the dim from where it stood when closed, keeps the marks until it has lifted, then drops the view", () => {
    const open = nextLensView(null, MARKS, 0, false)!;
    const half = LENS_DIM_MS / 2;
    const closing = nextLensView(open, null, half, false)!;
    expect(closing.on).toBe(false);
    expect(closing.marks.size).toBe(3);
    expect(lensRamp(closing, half, false)).toBeCloseTo(lensRamp(open, half, false));
    expect(lensRamp(closing, half + LENS_DIM_MS, false)).toBe(0);
    expect(nextLensView(closing, null, half + LENS_DIM_MS, false)).toBeNull();
  });

  it("keeps its clock while it stays open, so new counts (a replay step) do not restart the dim", () => {
    const open = nextLensView(null, MARKS, 0, false)!;
    const next = nextLensView(open, [{ conceptId: "capability:camera", count: 12, rank: 1 }], 50, false)!;
    expect(next.changedAt).toBe(0);
    expect(next.marks.get("capability:camera")?.count).toBe(12);
  });

  it("steps a count once from `stepFrom` down to `count`, and the same step given again keeps its clock", () => {
    const stepped: MapLensMark[] = [{ conceptId: "capability:camera", count: 10, rank: 1, stepFrom: 14 }];
    const view = nextLensView(nextLensView(null, MARKS, 0, false), stepped, 1_000, false)!;
    const step = view.steps.get("capability:camera")!;
    expect(step).toEqual({ from: 14, to: 10, at: 1_000 });
    expect(stepProgress(step, 1_000, false)).toBe(0);
    expect(stepProgress(step, 1_000 + LENS_STEP_MS, false)).toBe(1);
    const again = nextLensView(view, stepped, 1_100, false)!;
    expect(again.steps.get("capability:camera")).toBe(step);
    expect(nextLensView(again, [{ conceptId: "capability:camera", count: 10, rank: 1 }], 1_200, false)!.steps.size).toBe(0);
  });

  it("under reduced motion the dim arrives and a step swaps at once, and closing it lifts the dim at once", () => {
    const view = nextLensView(null, [{ conceptId: "capability:camera", count: 10, rank: 1, stepFrom: 14 }], 0, true)!;
    expect(lensRamp(view, 0, true)).toBe(1);
    expect(stepProgress(view.steps.get("capability:camera")!, 0, true)).toBe(1);
    expect(lensRamp(nextLensView(view, null, 0, true)!, 0, true)).toBe(0);
  });
});
