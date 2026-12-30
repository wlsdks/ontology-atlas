import { describe, expect, it } from "vitest";

import { RECENT_SPOTLIGHT_REVEAL_MAX } from "../../../model/visibility/tier-visibility";
import { namedFirst } from "../paint-dial";

describe("the concepts a lens names before every other", () => {
  it("names a path's two ends, then what lies between", () => {
    expect(namedFirst("path", new Set(["a", "b", "c", "d"]))).toEqual(["a", "d", "b", "c"]);
  });

  it("names every concept of a set, and of a wide one only the first the map can read", () => {
    expect(namedFirst("constellation", new Set(["a", "b"]))).toEqual(["a", "b"]);
    const wide = Array.from({ length: RECENT_SPOTLIGHT_REVEAL_MAX + 6 }, (_, i) => `c${i}`);
    expect(namedFirst("constellation", new Set(wide))).toEqual(wide.slice(0, RECENT_SPOTLIGHT_REVEAL_MAX));
  });

  it("leaves the names of recent changes to the map", () => {
    expect(namedFirst("recent", new Set(["a"]))).toBeNull();
    expect(namedFirst("constellation", null)).toBeNull();
  });
});
