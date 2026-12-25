import { describe, expect, it } from "vitest";
import type { ToReviewCounts } from "@/features/vault-ontology";
import { recheckLineState } from "./recheck-line-counts";

const counts: ToReviewCounts = { kind: "due", total: 2, changed: 1, raised: 1, due: new Set(["capability:refund", "capability:closure"]), untold: 0 };
const none: ToReviewCounts = { kind: "none" };

describe("the map's recheck line", () => {
  it("shows due items, else asks for the code folder while code was never compared, else hides", () => {
    expect(recheckLineState(counts, "no-paths", "unbound")).toEqual(counts);
    expect(recheckLineState(none, "no-paths", "unbound")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "unreadable", "unbound")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "measured", "unbound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "reading", "unbound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(null, "measured", "unbound")).toEqual({ kind: "hidden" });
  });

  it("says how many could not be told, although nothing is due", () => {
    const untold: ToReviewCounts = { kind: "untold", untold: 65 };
    expect(recheckLineState(untold, "measured", "bound")).toEqual(untold);
    expect(recheckLineState(untold, "unreadable", "bound"), "no connected folder could be read: connecting comes first").toEqual({ kind: "unmeasured" });
  });

  it("stops asking for the code folder once it is connected, although no concept names a file yet", () => {
    expect(recheckLineState(none, "no-paths", "bound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "no-paths", "loading"), "asks, then takes it back").toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "unreadable", "bound"), "a connected folder that cannot be read is chosen again").toEqual({ kind: "unmeasured" });
  });
});
