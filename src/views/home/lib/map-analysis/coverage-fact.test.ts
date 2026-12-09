import { describe, expect, it } from "vitest";
import { coverageFitsBesideKeys, coverageMeterSteps } from "./coverage-fact";

describe("coverageMeterSteps", () => {
  it("fills the share of ten steps", () => {
    expect(coverageMeterSteps(7, 100)).toBe(1);
    expect(coverageMeterSteps(62, 100)).toBe(6);
  });

  it("reads none only at zero and all only at every feature", () => {
    expect(coverageMeterSteps(0, 100)).toBe(0);
    expect(coverageMeterSteps(1, 100)).toBe(1);
    expect(coverageMeterSteps(99, 100)).toBe(9);
    expect(coverageMeterSteps(100, 100)).toBe(10);
  });

  it("draws an empty meter when nothing was counted", () => {
    expect(coverageMeterSteps(0, 0)).toBe(0);
    expect(coverageMeterSteps(Number.NaN, 100)).toBe(0);
  });
});

describe("coverageFitsBesideKeys", () => {
  const widths = { rowPx: 928, rowGapPx: 12, cameraPx: 360, legendChromePx: 26, keysPx: 120, coveragePx: 260 };

  it("fits when the keys, the fact and the camera group share the row", () => {
    expect(coverageFitsBesideKeys(widths)).toBe(true);
  });

  it("steps out whole when the row is one pixel short", () => {
    const exact = widths.legendChromePx + widths.keysPx + widths.coveragePx + widths.rowGapPx + widths.cameraPx;
    expect(coverageFitsBesideKeys({ ...widths, rowPx: exact })).toBe(true);
    expect(coverageFitsBesideKeys({ ...widths, rowPx: exact - 1 })).toBe(false);
  });

  it("counts no gap for a camera group that is not drawn", () => {
    expect(coverageFitsBesideKeys({ ...widths, rowPx: 406, cameraPx: 0 })).toBe(true);
  });
});
