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

const NONE = new Map<string, never>();

describe("what is to review", () => {
  it("counts what Review lists: a kept document only when its code changed too", () => {
    const stalePaths = new Map([["capability:closure", {}], ["capability:checkout", {}]]);
    expect(toReviewCounts(nodes, reviewRows, { stalePaths, untold: NONE })).toEqual({
      kind: "due",
      total: 3,
      changed: 1,
      due: new Set(["capability:closure", "capability:checkout", "capability:refund"]),
      untold: 0,
    });
    const kept = toReviewCounts(nodes, reviewRows, { stalePaths: NONE, untold: NONE });
    expect(kept).toMatchObject({ kind: "due", total: 1, due: new Set(["capability:refund"]) });
    const onlyKept = toReviewCounts(nodes, reviewRows.slice(1), { stalePaths: NONE, untold: NONE });
    expect(onlyKept).toEqual({ kind: "none" });
  });

  it("claims that nothing is due only where every concept could be told", () => {
    const untold = new Map([["capability:checkout", {}], ["capability:refund", {}]]);
    expect(toReviewCounts(nodes, [], { stalePaths: NONE, untold: NONE })).toEqual({ kind: "none" });
    expect(toReviewCounts(nodes, [], { stalePaths: NONE, untold })).toEqual({ kind: "untold", untold: 2 });
    expect(toReviewCounts(nodes, reviewRows, { stalePaths: NONE, untold })).toMatchObject({ kind: "due", total: 1, untold: 2 });
  });
});
