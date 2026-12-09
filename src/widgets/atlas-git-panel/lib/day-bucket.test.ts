import { describe, expect, it } from "vitest";

import { dayBucket } from "./day-bucket";

const SEOUL = "Asia/Seoul";
// 2026-12-09 13:00 in Seoul.
const NOW = Date.parse("2026-12-09T04:00:00.000Z");

describe("dayBucket", () => {
  it("names today and yesterday by calendar day in the zone, not by 24-hour windows", () => {
    expect(dayBucket("2026-12-08T15:30:00.000Z", NOW, "ko", SEOUL)?.relation).toBe("today");
    expect(dayBucket("2026-12-08T14:59:00.000Z", NOW, "ko", SEOUL)?.relation).toBe("yesterday");
    expect(dayBucket("2026-12-07T14:59:00.000Z", NOW, "ko", SEOUL)?.relation).toBe("earlier");
  });

  it("gives commits of one day one key, and a date in the reader's language", () => {
    const morning = dayBucket("2026-12-07T01:00:00.000Z", NOW, "en", SEOUL);
    const evening = dayBucket("2026-12-07T12:00:00.000Z", NOW, "en", SEOUL);
    expect(morning?.key).toBe("2026-12-07");
    expect(evening?.key).toBe(morning?.key);
    expect(morning?.date).toBe("Dec 7");
    expect(dayBucket("2026-12-07T01:00:00.000Z", NOW, "ko", SEOUL)?.date).toBe("12월 7일");
  });

  it("adds the year only for a commit from another year", () => {
    expect(dayBucket("2025-11-28T03:00:00.000Z", NOW, "en", SEOUL)?.date).toBe("Nov 28, 2025");
  });

  it("finds yesterday across a short daylight-saving day", () => {
    // 2026-03-08 is 23 hours long in New York; 00:30 on the 9th looks back to the 8th.
    const reference = Date.parse("2026-03-09T04:30:00.000Z");
    expect(dayBucket("2026-03-08T16:00:00.000Z", reference, "en", "America/New_York")?.relation).toBe("yesterday");
  });

  it("returns nothing for a time it cannot read", () => {
    expect(dayBucket("not a time", NOW, "en", SEOUL)).toBeNull();
  });
});
