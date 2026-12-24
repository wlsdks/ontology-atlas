import { describe, expect, it } from "vitest";
import { hasUnaccountedMtimeChange } from "./mtime-conflict";

describe("hasUnaccountedMtimeChange", () => {
  it.each([
    ["no version was seen at open", { baseline: null, current: 100, selfEditAtMs: null }],
    ["there is no version now", { baseline: 100, current: undefined, selfEditAtMs: null }],
    ["the version is the one opened", { baseline: 100, current: 100, selfEditAtMs: null }],
    ["it is the one opened, as a date", { baseline: "2026-07-24T00:00:00.000Z", current: "2026-07-24T00:00:00.000Z", selfEditAtMs: null }],
    ["this session wrote the version", { baseline: 100, current: 200, selfEditAtMs: 205 }],
    ["the app was writing it at that moment", { baseline: 100, current: 200, selfEditAtMs: null, wroteInAppAt: (atMs: number) => atMs === 200 }],
  ])("says nothing when %s", (_, change) => {
    expect(hasUnaccountedMtimeChange(change)).toBe(false);
  });

  it("speaks of a change nobody here made", () => {
    expect(hasUnaccountedMtimeChange({ baseline: 100, current: 200, selfEditAtMs: null })).toBe(true);
  });

  it("speaks of a change made after this session's own save", () => {
    expect(hasUnaccountedMtimeChange({ baseline: 100, current: 300, selfEditAtMs: 205 })).toBe(true);
    expect(hasUnaccountedMtimeChange({ baseline: "2026-07-24T00:00:00.000Z", current: "2026-07-24T02:00:00.000Z", selfEditAtMs: Date.parse("2026-07-24T01:00:00.000Z") })).toBe(true);
  });
});
