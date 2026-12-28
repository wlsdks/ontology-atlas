import { describe, expect, it } from "vitest";
import type { ToReviewCounts } from "@/features/vault-ontology";
import { recheckLineState } from "./recheck-line-counts";

const counts: ToReviewCounts = { kind: "due", total: 2, changed: 1, raised: new Set(), due: new Set(["capability:refund", "capability:closure"]), untold: 0 };
const none: ToReviewCounts = { kind: "none", raised: new Set(["capability:closure"]) };

describe("the map's recheck line", () => {
  it("shows due items, else asks for the code folder while code was never compared, else hides", () => {
    expect(recheckLineState(counts, "no-paths", "unbound", false)).toEqual(counts);
    expect(recheckLineState(none, "no-paths", "unbound", false)).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "unreadable", "unbound", false)).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "measured", "unbound", false)).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "reading", "unbound", false)).toEqual({ kind: "hidden" });
    expect(recheckLineState(null, "measured", "unbound", false)).toEqual({ kind: "hidden" });
  });

  it("says how many could not be told, although nothing is due", () => {
    const untold: ToReviewCounts = { kind: "untold", untold: 65, raised: new Set() };
    expect(recheckLineState(untold, "measured", "bound", false)).toEqual(untold);
    expect(recheckLineState(untold, "unreadable", "bound", true), "no connected folder could be read: connecting comes first").toEqual({ kind: "unmeasured" });
  });

  it("stops asking for the code folder once it is connected, although no concept names a file yet", () => {
    expect(recheckLineState(none, "no-paths", "bound", false)).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "no-paths", "loading", false), "asks, then takes it back").toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "unreadable", "bound", true), "a connected folder that cannot be read is chosen again").toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "unreadable", "bound", false), "the map is in no repository").toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "unreadable", "bound", null), "asks, then takes it back").toEqual({ kind: "hidden" });
  });
});
