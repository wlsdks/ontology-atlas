import { describe, expect, it } from "vitest";
import { toSlugTarget } from "./agent-activity-log";

describe("activity log facts", () => {
  it("passes only real node candidate shapes through as slugs", () => {
    expect(toSlugTarget("capabilities/checkout")).toBe("capabilities/checkout");
    expect(toSlugTarget("수납-정책")).toBe("수납-정책");
    expect(toSlugTarget("(batch)")).toBeNull();
    expect(toSlugTarget("docs/meeting.md")).toBeNull();
    expect(toSlugTarget("a b")).toBeNull();
  });
});
