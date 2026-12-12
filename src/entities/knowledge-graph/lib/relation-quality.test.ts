import { describe, expect, it } from "vitest";
import { classifyRelationQuality } from "./relation-quality";

function edge(overrides: {
  type?: string;
  evidenceIds?: string[];
  lastApprovedBy?: string;
}) {
  return {
    type: overrides.type ?? "contains",
    evidenceIds: overrides.evidenceIds ?? [],
    lastApprovedBy: overrides.lastApprovedBy ?? "",
  };
}

describe("classifyRelationQuality", () => {
  it("classifies unevidenced, unapproved relations as needing review", () => {
    expect(classifyRelationQuality(edge({ evidenceIds: [], lastApprovedBy: "" }))).toBe(
      "review",
    );
  });

  it("classifies related_to relations as weak regardless of evidence", () => {
    expect(
      classifyRelationQuality(
        edge({ type: "related_to", evidenceIds: ["doc-a"], lastApprovedBy: "system" }),
      ),
    ).toBe("weak");
  });

  it("classifies evidenced structural relations as strong", () => {
    for (const type of ["contains", "belongs_to", "depends_on", "implements", "uses"]) {
      expect(
        classifyRelationQuality(edge({ type, evidenceIds: ["doc-a"] })),
      ).toBe("strong");
    }
  });

  it("classifies an evidenced, unrecognized relation type as supported", () => {
    expect(
      classifyRelationQuality(edge({ type: "custom_link", evidenceIds: ["doc-a"] })),
    ).toBe("supported");
  });

  it("treats a human approval alone (no evidence) as enough to avoid review", () => {
    expect(
      classifyRelationQuality(
        edge({ type: "custom_link", evidenceIds: [], lastApprovedBy: "system" }),
      ),
    ).toBe("supported");
  });
});

