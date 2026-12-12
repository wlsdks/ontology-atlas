import { describe, expect, it } from "vitest";

import { DEFAULT_ROOT_FONT_PX, rootFontPx } from "./root-font-size";

describe("rootFontPx", () => {
  it("defaults the root to 16, the value a browser starts at, where there is no page", () => {
    expect(rootFontPx()).toBe(DEFAULT_ROOT_FONT_PX);
  });
});
