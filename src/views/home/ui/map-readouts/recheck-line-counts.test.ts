import { describe, expect, it } from "vitest";
import { recheckLineState } from "./recheck-line-counts";

const counts = { total: 2, changed: 1, raised: 1, due: new Set(["capability:refund", "capability:closure"]) };
const none = { total: 0, changed: 0, raised: 0, due: new Set<string>() };

describe("the map's recheck line", () => {
  it("shows due items, else asks for the code folder while code was never compared, else hides", () => {
    expect(recheckLineState(counts, "no-paths", "unbound")).toEqual({ kind: "due", counts });
    expect(recheckLineState(none, "no-paths", "unbound")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "unreadable", "unbound")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "measured", "unbound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "reading", "unbound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(null, "measured", "unbound")).toEqual({ kind: "hidden" });
  });

  it("stops asking for the code folder once it is connected, although no concept names a file yet", () => {
    expect(recheckLineState(none, "no-paths", "bound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "no-paths", "loading"), "asks, then takes it back").toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "unreadable", "bound"), "a connected folder that cannot be read is chosen again").toEqual({ kind: "unmeasured" });
  });
});
