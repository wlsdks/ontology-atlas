import { describe, expect, it } from "vitest";
import { resolveIndexPanelState } from "./index-panel-state";

describe("resolveIndexPanelState", () => {
  it("prefers the URL state when present", () => {
    expect(resolveIndexPanelState("collapsed", "expanded")).toBe("collapsed");
    expect(resolveIndexPanelState("expanded", "collapsed")).toBe("expanded");
  });

  it("falls back to the stored preference when URL is absent", () => {
    expect(resolveIndexPanelState(null, "collapsed")).toBe("collapsed");
  });

  it("defaults to expanded when neither source is set", () => {
    expect(resolveIndexPanelState(null, null)).toBe("expanded");
  });
});
