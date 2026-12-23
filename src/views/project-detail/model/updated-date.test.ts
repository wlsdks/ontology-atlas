import { describe, expect, it } from "vitest";

import { changedWords, latestChangeMs } from "./updated-date";

const NOW = new Date(2026, 11, 9, 12).getTime();
const ago = (days: number) => `${days} ago`;
const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).getTime();

describe("changedWords", () => {
  it("counts the last week in days, then names the day in each locale's own form", () => {
    expect(changedWords(at(2026, 12, 9), "ko", NOW, ago)).toBe("0 ago");
    expect(changedWords(at(2026, 12, 3), "ko", NOW, ago)).toBe("6 ago");
    expect(changedWords(at(2026, 11, 13), "ko", NOW, ago)).toBe("11월 13일");
    expect(changedWords(at(2026, 11, 13), "en", NOW, ago)).toBe("Nov 13");
  });

  it("adds the year to a day from another year", () => {
    expect(changedWords(at(2025, 1, 3), "en", NOW, ago)).toBe("Jan 3, 2025");
  });
});

describe("latestChangeMs", () => {
  it("takes the newest readable time, and none when there is none", () => {
    expect(latestChangeMs(["2026-11-13T00:00:00Z", undefined, "2026-12-09T00:00:00Z", "not a date"])).toBe(Date.parse("2026-12-09T00:00:00Z"));
    expect(latestChangeMs([null, "x"])).toBeNull();
  });
});
