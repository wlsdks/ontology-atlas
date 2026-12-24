import { describe, expect, it } from "vitest";

import { recordedDays, showsProgressChart } from "./source-progress-shapes";

const series = (...counts: number[]) => counts.map((count) => ({ count }));

describe("recordedDays", () => {
  it("counts the buckets where the page count rose, not the buckets that held pages", () => {
    expect(recordedDays(series(0, 2, 2, 5, 5, 6))).toBe(3);
    expect(recordedDays(series(4, 4, 4))).toBe(1);
    expect(recordedDays([])).toBe(0);
  });
});

describe("showsProgressChart", () => {
  it("waits for three recorded days, because fewer is a step and not a history", () => {
    expect(showsProgressChart(series(0, 1, 2))).toBe(false);
    expect(showsProgressChart(series(0, 1, 2, 3))).toBe(true);
  });
});
