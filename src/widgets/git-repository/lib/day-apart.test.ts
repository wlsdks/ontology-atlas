import { expect, it } from "vitest";

import { dayApart } from "./day-apart";

it("counts days of the calendar, not of 24 hours", () => {
  const now = new Date(2026, 11, 28, 0, 5);
  expect(dayApart(new Date(2026, 11, 28, 0, 1), now)).toBe(0);
  expect(dayApart(new Date(2026, 11, 27, 23, 59), now)).toBe(1);
  expect(dayApart(new Date(2026, 11, 26, 0, 1), now)).toBe(2);
  expect(dayApart(new Date(2025, 11, 28), now)).toBe(365);
});
