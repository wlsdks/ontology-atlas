import { describe, expect, it } from "vitest";

import {
  clusterBarRect,
  clusterChipLabel,
  clusterChipOccupancyRect,
  clusterChipRect,
  clusterChipScale,
  CLUSTER_CHIP_HEIGHT,
} from "./cluster-chips/control-placement";

/**
 * Hit-testing (`topology-pointer-hit-tests.ts`) and drawing
 * (`ui/frame-draw/labels/paint-chips.ts`) must use the same `clusterChipRect` /
 * `clusterChipLabel` or click coordinates drift. That shared geometry is this
 * slice's load-bearing contract, so it is unit-tested here; the actual canvas
 * pixels are verified on the running screen.
 */
describe("clusterChipLabel", () => {
  it("says how many wait behind it", () => {
    expect(clusterChipLabel(108)).toBe("+108");
    expect(clusterChipLabel(5)).toBe("+5");
  });
});

describe("clusterChipScale", () => {
  it("follows the camera scale but clamps to a 0.85-1.5 band to stay legible", () => {
    expect(clusterChipScale(1)).toBe(1);
    expect(clusterChipScale(0.4)).toBe(0.85);
    expect(clusterChipScale(3)).toBe(1.5);
    expect(clusterChipScale(1.2)).toBeCloseTo(1.2, 6);
  });
  it("a non-finite scale falls back to 1", () => {
    expect(clusterChipScale(Number.NaN)).toBe(1);
  });
});

describe("clusterChipRect scale", () => {
  it("width and height scale proportionally with scale (shared by hit and draw)", () => {
    const base = clusterChipRect(0, 0, "+12", 1);
    const big = clusterChipRect(0, 0, "+12", 1.5);
    expect(big.w).toBeCloseTo(base.w * 1.5, 6);
    expect(big.h).toBeCloseTo(base.h * 1.5, 6);
    // The centre stays on the anchor.
    expect(big.x + big.w / 2).toBeCloseTo(0, 6);
  });
});

describe("clusterChipRect", () => {
  it("places the rectangle around the anchor (centre = anchor)", () => {
    const rect = clusterChipRect(200, 150, "+12");
    expect(rect.x + rect.w / 2).toBeCloseTo(200, 6);
    expect(rect.y + rect.h / 2).toBeCloseTo(150, 6);
    expect(rect.h).toBe(CLUSTER_CHIP_HEIGHT);
  });

  it("a longer label gives a wider rectangle (reflects the digit count)", () => {
    const narrow = clusterChipRect(0, 0, "+9");
    const wide = clusterChipRect(0, 0, "+108");
    expect(wide.w).toBeGreaterThan(narrow.w);
  });

  it("point-in-rect: the anchor point is always inside the rectangle", () => {
    const cx = 300;
    const cy = 220;
    const rect = clusterChipRect(cx, cy, clusterChipLabel(40));
    expect(cx >= rect.x && cx <= rect.x + rect.w).toBe(true);
    expect(cy >= rect.y && cy <= rect.y + rect.h).toBe(true);
  });
});

/**
 * `clusterChipOccupancyRect` must take the **same branches** as `drawClusterChip`. Diverge and
 * labels either overlap the control (a missed reservation) or dodge empty space (a ghost one).
 */
describe("clusterChipOccupancyRect (label reservation for the controls)", () => {
  const base = { screenX: 400, screenY: 300, count: 31, hovered: false, focused: true };
  const parent = { screenX: 200, screenY: 250, screenRadius: 18 };

  it("a chip that stands for no node reserves its pill", () => {
    expect(clusterChipOccupancyRect({ ...base, expanded: false })).toEqual(clusterChipRect(400, 300, "+31"));
  });

  it("a node's control reserves the bar above it, open or closed", () => {
    expect(clusterChipOccupancyRect({ ...base, parent, expanded: false })).toEqual(clusterBarRect(200, 250, 18, "Expand 24"));
    expect(clusterChipOccupancyRect({ ...base, parent, expanded: true })).toEqual(clusterBarRect(200, 250, 18, "Collapse"));
  });

  it("reserves nothing at the start of the reveal ramp, nor on a node nobody selected", () => {
    expect(clusterChipOccupancyRect({ ...base, parent, expanded: false, revealT: 1 })).toBeNull();
    expect(clusterChipOccupancyRect({ ...base, parent, expanded: true, revealT: 0 })).toBeNull();
    expect(clusterChipOccupancyRect({ ...base, parent, expanded: false, focused: false })).toBeNull();
  });

  it("the zoom scale carries through to the reserved width as well", () => {
    const small = clusterChipOccupancyRect({ ...base, expanded: false, scale: 1 })!;
    const large = clusterChipOccupancyRect({ ...base, expanded: false, scale: 1.5 })!;
    expect(large.w).toBeCloseTo(small.w * 1.5);
    expect(large.h).toBeCloseTo(small.h * 1.5);
  });
});
