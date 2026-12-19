import { describe, expect, it } from "vitest";
import { createMeasureText } from "./fit";

describe("createMeasureText", () => {
  it("memoises by font and text", () => {
    const m = createMeasureText();
    const w = m("hello", "600 12px sans-serif");
    expect(w).toBeGreaterThan(0);
    expect(m("hello", "600 12px sans-serif")).toBe(w);
  });
});
