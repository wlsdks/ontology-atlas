import { describe, expect, it } from "vitest";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import { toReviewCounts } from "@/features/vault-ontology";
import { recheckLineState } from "./recheck-line-counts";

const nodes = [
  { id: "capability:refund", evidenceIds: ["capabilities/refund"] },
  { id: "capability:closure", evidenceIds: ["capabilities/account-closure"] },
  { id: "capability:checkout", evidenceIds: ["capabilities/checkout"] },
];
const reviewRows: ReviewQueueRow[] = [
  { slug: "capabilities/refund", title: "Refund", reason: "changed-since-review" },
  { slug: "capabilities/account-closure", title: "Account closure", reason: "raised" },
];

describe("the map's recheck line", () => {
  it("counts distinct concepts: one both raised and stale counts once in the total", () => {
    const stale = new Map([["capability:closure", {}], ["capability:checkout", {}]]);
    expect(toReviewCounts(nodes, reviewRows, stale)).toEqual({ total: 3, changed: 1, raised: 1, due: new Set(["capability:closure", "capability:checkout", "capability:refund"]) });
  });

  it("shows due items, else asks for the code folder while code was never compared, else hides", () => {
    const counts = toReviewCounts(nodes, reviewRows, new Map());
    expect(recheckLineState(counts, "no-paths", "unbound")).toEqual({ kind: "due", counts });
    const none = toReviewCounts(nodes, [], new Map());
    expect(recheckLineState(none, "no-paths", "unbound")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "unreadable", "unbound")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "measured", "unbound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "reading", "unbound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(null, "measured", "unbound")).toEqual({ kind: "hidden" });
  });

  it("stops asking for the code folder once it is connected, although no concept names a file yet", () => {
    const none = toReviewCounts(nodes, [], new Map());
    expect(recheckLineState(none, "no-paths", "bound")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "no-paths", "loading"), "asks, then takes it back").toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "unreadable", "bound"), "a connected folder that cannot be read is chosen again").toEqual({ kind: "unmeasured" });
  });
});
