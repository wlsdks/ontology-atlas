import { describe, expect, it } from "vitest";
import { formatSnapshotSummary } from "@/shared/lib/git/atlas-git-changes";

/**
 * Atlas Git summary arithmetic of the web Atlas Git panel (`src/shared/lib/git/atlas-git-changes.ts`),
 * pinned to fixed outputs. `src-tauri/src/git/changes.rs` is the Rust mirror; its unit tests verify the
 * same fixtures, so the two surfaces report the same history.
 */

const CHANGE_FIXTURES = [
  {
    name: "one added one modified",
    changes: [
      { status: "added", kind: "capability", slug: "capabilities/foo" },
      { status: "modified", kind: "element", slug: "elements/bar" },
    ],
    summary: "ontology snapshot: +1 concept, ~1 updated (capabilities/foo, elements/bar)",
  },
  {
    name: "five added (slug truncation)",
    changes: Array.from({ length: 5 }, (_, i) => ({
      status: "added",
      kind: null,
      slug: `n${i}`,
    })),
    summary: "ontology snapshot: +5 concepts (n0, n1, n2, +2)",
  },
  {
    name: "rename + delete",
    changes: [
      { status: "renamed", kind: null, slug: "moved" },
      { status: "deleted", kind: null, slug: "gone" },
    ],
    summary: "ontology snapshot: \u21921 renamed, -1 removed (moved, gone)",
  },
  { name: "no changes", changes: [], summary: "ontology snapshot: no concept changes" },
];

describe("atlas-git summary contract", () => {
  for (const fixture of CHANGE_FIXTURES) {
    it(`snapshot summary line: ${fixture.name}`, () => {
      expect(formatSnapshotSummary(fixture.changes)).toBe(fixture.summary);
    });
  }
});
