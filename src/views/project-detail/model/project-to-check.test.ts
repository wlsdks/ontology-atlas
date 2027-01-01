import { describe, expect, it } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";
import { buildProjectToCheck, type ProjectToCheckInput, type ToCheckRow } from "./project-to-check";

const SLUG = "shop";

function concept(slug: string, kind: string, title: string, projectIds: string[] = [SLUG], display?: string): KnowledgeGraphNode {
  return {
    id: `${kind}:${slug}`,
    title,
    ...(display ? { display } : {}),
    kind,
    projectIds,
    evidenceIds: [`docs/${slug}`],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  };
}

function input(overrides: Partial<ProjectToCheckInput>): ProjectToCheckInput {
  return {
    nodes: [],
    projectSlug: SLUG,
    reviewRows: [],
    stalePaths: new Map(),
    untold: new Map(),
    undefinedSlugs: new Set(),
    domainNameById: new Map(),
    locale: "en",
    ...overrides,
  };
}

const reasonsOf = (rows: readonly ToCheckRow[]) => rows.map((r) => r.reason);

describe("buildProjectToCheck", () => {
  it("ranks reasons: raised, changed after review, stale, unverifiable, then a missing definition", () => {
    const nodes = ["a", "b", "c", "d", "e"].map((s) => concept(s, "capability", s.toUpperCase()));
    const reviewRows: ReviewQueueRow[] = [
      { slug: "docs/d", title: "D", reason: "unverifiable" },
      { slug: "docs/b", title: "B", reason: "changed-since-review", reviewedBy: "kim" },
      { slug: "docs/a", title: "A", reason: "raised", note: "One capability or two?" },
    ];
    const result = buildProjectToCheck(
      input({
        nodes,
        reviewRows,
        stalePaths: new Map([["capability:c", { path: "src/c.ts", gone: false, changedAt: "2026-11-10T00:00:00Z", documentChangedAt: null }]]),
        undefinedSlugs: new Set(["docs/e"]),
      }),
    );
    expect(reasonsOf(result.rows)).toEqual(["raised", "changed-since-review", "stale", "unverifiable", "definition-missing"]);
    expect(result.rows[0]).toMatchObject({ note: "One capability or two?", docSlug: "docs/a" });
    expect(result.rows[1]).toMatchObject({ reviewedBy: "kim" });
    expect(result.rows[2]).toMatchObject({ path: "src/c.ts", pathGone: false, documentChangedAt: null });
  });

  it("orders stale rows gone first, then by the newest code change, then by name", () => {
    const nodes = ["old", "new", "gone", "same-a", "same-b"].map((s) => concept(s, "capability", s));
    const stalePaths = new Map([
      ["capability:old", { path: "src/old.ts", gone: false, changedAt: "2026-11-01T00:00:00Z", documentChangedAt: null }],
      ["capability:new", { path: "src/new.ts", gone: false, changedAt: "2026-11-15T00:00:00Z", documentChangedAt: null }],
      ["capability:gone", { path: "src/gone.ts", gone: true, changedAt: null, documentChangedAt: null }],
      ["capability:same-b", { path: "src/b.ts", gone: false, changedAt: "2026-11-05T00:00:00Z", documentChangedAt: null }],
      ["capability:same-a", { path: "src/a.ts", gone: false, changedAt: "2026-11-05T00:00:00Z", documentChangedAt: null }],
    ]);
    const { rows } = buildProjectToCheck(input({ nodes, stalePaths }));
    expect(rows.map((r) => r.name)).toEqual(["gone", "new", "same-a", "same-b", "old"]);
  });

  it("breaks ties inside a reason by the display name the page shows", () => {
    const nodes = [concept("x", "capability", "Zeta", [SLUG], "Alpha"), concept("y", "capability", "Beta")];
    const undefinedSlugs = new Set([
      "docs/x",
      "docs/y",
    ]);
    const { rows } = buildProjectToCheck(input({ nodes, undefinedSlugs }));
    expect(rows.map((r) => r.name)).toEqual(["Alpha", "Beta"]);
  });

  it("counts every kind of this project's concepts Review lists, and the folder's beside them", () => {
    const nodes = [
      concept("mine", "capability", "Mine"),
      concept("theirs", "capability", "Theirs", ["other"]),
      concept("part", "element", "Part"),
      concept("gap", "capability", "Gap"),
      concept("kept", "capability", "Kept"),
      concept("doubted", "capability", "Doubted", ["other"]),
    ];
    const stalePaths = new Map([
      ["capability:mine", { path: "src/mine.ts", gone: false, changedAt: null, documentChangedAt: null }],
      ["capability:theirs", { path: "src/theirs.ts", gone: false, changedAt: null, documentChangedAt: null }],
      ["element:part", { path: "src/part.ts", gone: false, changedAt: null, documentChangedAt: null }],
    ]);
    const reviewRows: ReviewQueueRow[] = [
      { slug: "docs/theirs", title: "Theirs", reason: "raised" },
      { slug: "docs/kept", title: "Kept", reason: "raised" },
      { slug: "docs/doubted", title: "Doubted", reason: "unverifiable" },
    ];
    const result = buildProjectToCheck(input({ nodes, stalePaths, reviewRows, undefinedSlugs: new Set(["docs/gap"]) }));
    expect([...result.reviewIds].sort()).toEqual(["capability:mine", "element:part"]);
    expect(result.folderReviewCount, "what is only kept for a person is not Review's").toBe(4);
  });

  it("lists a missing definition once, for the document that lacks it, not for the concepts it names", () => {
    const pay = concept("pay", "capability", "Pay");
    const stub = (slug: string): KnowledgeGraphNode => ({ ...concept(slug, "element", slug), evidenceIds: ["docs/pay"], hasOwnDocument: false });
    const undefinedSlugs = new Set(["docs/pay"]);
    const { rows } = buildProjectToCheck(input({ nodes: [pay, stub("ledger"), stub("gateway")], undefinedSlugs }));
    expect(rows.map((r) => r.nodeId)).toEqual(["capability:pay"]);
  });

  it("shows a concept once, under its highest-ranked reason, and counts concepts rather than reasons", () => {
    const nodes = [concept("pay", "capability", "Pay"), concept("ship", "capability", "Ship")];
    const result = buildProjectToCheck(
      input({
        nodes,
        reviewRows: [{ slug: "docs/pay", title: "Pay", reason: "raised", note: "One or two?" }],
        stalePaths: new Map([["capability:pay", { path: "src/pay.ts", gone: false, changedAt: "2026-11-10T00:00:00Z", documentChangedAt: null }]]),
        undefinedSlugs: new Set([
          "docs/pay",
          "docs/ship",
        ]),
      }),
    );
    expect(result.conceptRows.map((r) => [r.reason, r.nodeId])).toEqual([
      ["raised", "capability:pay"],
      ["definition-missing", "capability:ship"],
    ]);
    expect(result.conceptCount).toBe(2);
    expect(reasonsOf(result.rows)).toEqual(["raised", "stale", "definition-missing", "definition-missing"]);
  });

  it("names the domain a row belongs to", () => {
    const nodes = [concept("a", "capability", "A")];
    const undefinedSlugs = new Set(["docs/a"]);
    const { rows } = buildProjectToCheck(input({ nodes, undefinedSlugs, domainNameById: new Map([["capability:a", "Orders"]]) }));
    expect(rows[0]?.domainName).toBe("Orders");
  });
});
