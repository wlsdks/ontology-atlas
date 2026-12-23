import { describe, expect, it } from "vitest";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import { toReviewCounts } from "./to-review-counts";

const nodes = [
  { id: "capability:refund", evidenceIds: ["capabilities/refund"] },
  { id: "capability:closure", evidenceIds: ["capabilities/account-closure"] },
  { id: "capability:checkout", evidenceIds: ["capabilities/checkout"] },
];
const reviewRows: ReviewQueueRow[] = [
  { slug: "capabilities/refund", title: "Refund", reason: "changed-since-review" },
  { slug: "capabilities/account-closure", title: "Account closure", reason: "raised" },
];

describe("what is to review", () => {
  it("counts distinct concepts: one both raised and stale counts once in the total", () => {
    const stale = new Map([["capability:closure", {}], ["capability:checkout", {}]]);
    expect(toReviewCounts(nodes, reviewRows, stale)).toEqual({
      total: 3,
      changed: 1,
      raised: 1,
      due: new Set(["capability:closure", "capability:checkout", "capability:refund"]),
    });
  });
});
