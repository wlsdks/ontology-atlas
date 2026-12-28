import { describe, expect, it } from "vitest";

import { axisPercent, daysAgo, driftMarks } from "./drift-track";

const NOW = Date.parse("2026-12-09T12:00:00Z");

describe("daysAgo", () => {
  it("counts the calendar's days, so a change at 23:00 is yesterday's at 09:00 the next morning", () => {
    const morning = new Date(2026, 11, 9, 9).getTime();
    expect(daysAgo(new Date(2026, 11, 8, 23).toISOString(), morning)).toBe(1);
    expect(daysAgo(new Date(2026, 11, 9, 0, 5).toISOString(), morning)).toBe(0);
  });

  it("counts whole days back from now, today as 0, and keeps an unknown time unknown", () => {
    expect(daysAgo("2026-12-09T01:00:00Z", NOW)).toBe(0);
    expect(daysAgo("2026-12-08T11:00:00Z", NOW)).toBe(1);
    expect(daysAgo("2026-11-01T00:00:00Z", NOW)).toBe(38);
    expect(daysAgo("2026-12-10T00:00:00Z", NOW), "a clock ahead of this one reads as today").toBe(0);
    expect(daysAgo(null, NOW)).toBeNull();
    expect(daysAgo("not a date", NOW)).toBeNull();
  });
});

describe("axisPercent", () => {
  it("runs from the oldest day at the left edge to today at the right, pinning older days to the edge", () => {
    expect(axisPercent(0, 14)).toBe(100);
    expect(axisPercent(7, 14)).toBe(50);
    expect(axisPercent(14, 14)).toBe(0);
    expect(axisPercent(40, 14)).toBe(0);
  });
});

describe("driftMarks", () => {
  it("places the document tick before the code tick that changed after it", () => {
    const marks = driftMarks({ documentChangedAt: "2026-12-03T12:00:00Z", pathChangedAt: "2026-12-08T12:00:00Z" }, NOW);
    expect(marks).toMatchObject({ documentAgo: 6, codeAgo: 1, gone: false });
    expect(marks.documentPercent!).toBeLessThan(marks.codePercent!);
  });

  it("draws a file that is gone at today, and leaves an unknown document time off the axis", () => {
    expect(driftMarks({ documentChangedAt: null, pathChangedAt: null, pathGone: true }, NOW)).toEqual({
      documentAgo: null,
      codeAgo: 0,
      documentPercent: null,
      codePercent: 100,
      gone: true,
      documentBeyond: false,
      codeBeyond: false,
      beyondDays: null,
    });
  });

  it("caps a side older than the axis at its left edge with the day count, instead of pinning it silently", () => {
    const marks = driftMarks({ documentChangedAt: "2026-10-31T12:00:00Z", pathChangedAt: "2026-12-08T12:00:00Z" }, NOW);
    expect(marks).toMatchObject({ documentAgo: 39, documentPercent: 0, documentBeyond: true, codeBeyond: false, beyondDays: 39 });
    expect(driftMarks({ documentChangedAt: "2026-12-07T12:00:00Z", pathChangedAt: "2026-12-08T12:00:00Z" }, NOW).beyondDays).toBeNull();
  });
});
