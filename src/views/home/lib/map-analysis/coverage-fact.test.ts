import { describe, expect, it } from "vitest";
import { bottomRowRoom, coverageMeterSteps } from "./coverage-fact";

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

describe("bottomRowRoom", () => {
  const widths = { rowPx: 1060, rowGapPx: 12, cameraPx: 240, scopePx: 120, legendChromePx: 26, keysPx: 400, coveragePx: 260 };
  const camera = widths.rowGapPx + widths.cameraPx;
  const keys = widths.legendChromePx + widths.keysPx;

  it("keeps the scope line and the coverage fact while the row holds both", () => {
    const exact = keys + camera + widths.scopePx + widths.coveragePx;
    expect(bottomRowRoom({ ...widths, rowPx: exact })).toEqual({ scope: true, coverage: true });
    expect(bottomRowRoom({ ...widths, rowPx: exact - 1 })).toEqual({ scope: true, coverage: false });
  });

  it("drops the scope line before the keys would leave their one line", () => {
    const exact = keys + camera + widths.scopePx;
    expect(bottomRowRoom({ ...widths, rowPx: exact }).scope).toBe(true);
    expect(bottomRowRoom({ ...widths, rowPx: exact - 1 })).toEqual({ scope: false, coverage: false });
  });

  it("counts no gap for a camera group that is not drawn", () => {
    expect(bottomRowRoom({ ...widths, rowPx: keys + widths.coveragePx, cameraPx: 0, scopePx: 0 }).coverage).toBe(true);
  });
});
