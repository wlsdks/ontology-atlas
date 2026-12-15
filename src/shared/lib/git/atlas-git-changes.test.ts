import { describe, expect, it } from "vitest";
import {
  countChangesByStatus,
  formatSnapshotSummary,
} from "./atlas-git-changes";

describe("countChangesByStatus", () => {
  it("counts each status and the total", () => {
    const counts = countChangesByStatus([
      { status: "added", slug: "a" },
      { status: "added", slug: "b" },
      { status: "modified", slug: "c" },
      { status: "deleted", slug: "d" },
      { status: "renamed", slug: "e" },
    ]);
    expect(counts).toEqual({ added: 2, modified: 1, deleted: 1, renamed: 1, total: 5 });
  });

  it("returns zeros for no changes", () => {
    expect(countChangesByStatus([])).toEqual({
      added: 0,
      modified: 0,
      deleted: 0,
      renamed: 0,
      total: 0,
    });
  });
});

describe("formatSnapshotSummary", () => {
  it("builds the headline with counts and representative slugs", () => {
    const summary = formatSnapshotSummary([
      { status: "added", slug: "a" },
      { status: "modified", slug: "b" },
    ]);
    expect(summary).toBe("ontology snapshot: +1 concept, ~1 updated (a, b)");
  });

  it("truncates the slug list at 3 with an overflow marker", () => {
    const summary = formatSnapshotSummary(
      Array.from({ length: 5 }, (_, i) => ({ status: "added", slug: `n${i}` })),
    );
    expect(summary).toBe("ontology snapshot: +5 concepts (n0, n1, n2, +2)");
  });

  it("mentions renames and removals", () => {
    const summary = formatSnapshotSummary([
      { status: "renamed", slug: "x" },
      { status: "deleted", slug: "y" },
    ]);
    expect(summary).toContain("→1 renamed");
    expect(summary).toContain("-1 removed");
  });

  it("falls back to 'no concept changes' for an empty set", () => {
    expect(formatSnapshotSummary([])).toBe("ontology snapshot: no concept changes");
  });
});
