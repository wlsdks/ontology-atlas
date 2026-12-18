import { describe, expect, it } from "vitest";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import { recheckLineCounts, recheckLineState } from "./recheck-line-counts";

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
    expect(recheckLineCounts(nodes, reviewRows, stale)).toEqual({ total: 3, changed: 1, raised: 1 });
  });

  it("shows due items, else asks for the code folder while code was never compared, else hides", () => {
    const counts = recheckLineCounts(nodes, reviewRows, new Map());
    expect(recheckLineState(counts, "no-paths")).toEqual({ kind: "due", counts });
    const none = recheckLineCounts(nodes, [], new Map());
    expect(recheckLineState(none, "no-paths")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "unreadable")).toEqual({ kind: "unmeasured" });
    expect(recheckLineState(none, "measured")).toEqual({ kind: "hidden" });
    expect(recheckLineState(none, "reading")).toEqual({ kind: "hidden" });
    expect(recheckLineState(null, "measured")).toEqual({ kind: "hidden" });
  });
});
