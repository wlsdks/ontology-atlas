import { describe, expect, it } from "vitest";

import { formatUpdatedDate } from "./updated-date";

const NOW = new Date(2026, 11, 9);

describe("formatUpdatedDate", () => {
  it("writes this year's date as month and day, in each locale's own form", () => {
    const date = new Date(2026, 11, 9);
    expect(formatUpdatedDate(date, "ko", NOW)).toBe("12.09");
    expect(formatUpdatedDate(date, "en", NOW)).toBe("Dec 9");
  });

  it("adds the year to a date from another year, and says nothing for a missing one", () => {
    expect(formatUpdatedDate(new Date(2025, 0, 3), "ko", NOW)).toBe("2025.01.03");
    expect(formatUpdatedDate(new Date(2025, 0, 3), "en", NOW)).toBe("Jan 3, 2025");
    expect(formatUpdatedDate(null, "en", NOW)).toBe("");
    expect(formatUpdatedDate("not a date", "en", NOW)).toBe("");
  });
});
