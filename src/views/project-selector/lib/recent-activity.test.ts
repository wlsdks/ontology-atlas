import { describe, expect, it } from "vitest";
import { resolveRecentActivityAgo } from "./recent-activity";

describe("resolveRecentActivityAgo", () => {
  const now = new Date("2026-07-18T12:00:00.000Z");

  it("labels same-day updates as today", () => {
    expect(resolveRecentActivityAgo(new Date("2026-07-18T01:00:00.000Z"), now)).toEqual({
      unit: "today",
    });
  });

  it("labels 1-day-old updates as yesterday", () => {
    expect(resolveRecentActivityAgo(new Date("2026-07-17T01:00:00.000Z"), now)).toEqual({
      unit: "yesterday",
    });
  });

  it("labels older updates with a day count", () => {
    expect(resolveRecentActivityAgo(new Date("2026-07-13T01:00:00.000Z"), now)).toEqual({
      unit: "daysAgo",
      days: 5,
    });
  });
});

