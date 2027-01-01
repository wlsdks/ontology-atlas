import { describe, expect, it } from "vitest";
import {
  resolveProjectCompletenessInsight,
  resolveProjectFreshnessInsight,
  resolveProjectImpactInsight,
} from "./insights";
import type { Project } from "./project";

function project(
  slug: string,
  dependencies: string[] = [],
  overrides: Partial<Project> = {},
): Project {
  const now = new Date("2026-04-12T00:00:00Z");
  return {
    slug,
    name: slug,
    category: "in-progress",
    status: "idea",
    description: "desc",
    tags: ["tag"],
    stack: ["stack"],
    links: [{ label: "Docs", url: "https://example.com" }],
    dependencies,
    screenshots: ["https://example.com/image.png"],
    timeline: { startedAt: now },
    isHub: false,
    position: { x: 0, y: 0 },
    createdAt: now,
    updatedAt: now,
    detail: "detail",
    owner: "jinan",
    ...overrides,
  };
}

describe("resolveProjectImpactInsight", () => {
  const projects = [
    project("iam"),
    project("reactor", ["iam"]),
    project("maps", ["iam"]),
    project("studio", ["iam", "reactor"]),
    project("pick", ["reactor"]),
  ];

  it("returns upstream closure for dependency context", () => {
    const insight = resolveProjectImpactInsight(projects, "studio", "upstream");

    expect(insight.highlightedSlugs.sort()).toEqual(
      ["iam", "reactor", "studio"].sort(),
    );
    expect(insight.highlightedEdgeIds).toEqual(
      expect.arrayContaining(["studio->iam", "studio->reactor", "reactor->iam"]),
    );
    expect(insight.relatedCount).toBe(2);
  });

  it("returns downstream closure for impact mode", () => {
    const insight = resolveProjectImpactInsight(projects, "iam", "downstream");

    expect(insight.highlightedSlugs.sort()).toEqual(
      ["iam", "reactor", "maps", "studio", "pick"].sort(),
    );
    expect(insight.highlightedEdgeIds).toEqual(
      expect.arrayContaining(["maps->iam", "studio->iam", "pick->reactor"]),
    );
  });

  it("returns no highlight when mode is none", () => {
    expect(resolveProjectImpactInsight(projects, "iam", "none")).toEqual({
      mode: "none",
      highlightedSlugs: [],
      highlightedEdgeIds: [],
      relatedCount: 0,
    });
  });
});

describe("resolveProjectCompletenessInsight", () => {
  it("returns a perfect score when all storytelling fields are present", () => {
    const insight = resolveProjectCompletenessInsight(project("maps"));

    expect(insight.score).toBe(100);
    expect(insight.prompts).toEqual([]);
  });

  it("returns missing field prompts when content is sparse", () => {
    const insight = resolveProjectCompletenessInsight(
      project("maps", [], {
        owner: "",
        timeline: {},
        tags: [],
      }),
    );

    expect(insight.score).toBeLessThan(100);
    expect(insight.missingFields).toEqual(
      expect.arrayContaining(["owner", "timeline", "tags"]),
    );
    expect(insight.prompts).toEqual(
      expect.arrayContaining([
        "담당자를 넣어 운영 주체를 명확히 하세요.",
      ]),
    );
  });
});

describe("freshness helpers", () => {
  const now = new Date("2026-04-14T00:00:00Z");

  it("marks recently updated projects as fresh", () => {
    const freshness = resolveProjectFreshnessInsight(project("maps"), now);
    expect(freshness).toEqual({
      level: "fresh",
      ageDays: 2,
    });
  });

  it("marks older projects as stale", () => {
    const staleProject = project("legacy", [], {
      updatedAt: new Date("2026-02-01T00:00:00Z"),
    });

    expect(resolveProjectFreshnessInsight(staleProject, now)).toEqual({
      level: "stale",
      ageDays: 72,
    });
  });
});
