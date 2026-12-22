import { describe, expect, it } from "vitest";

import { createDefaultsFromSelection, firstKindToMake } from "./create-defaults";

describe("create defaults from the map selection", () => {
  it("puts a new capability inside a selected domain", () => {
    expect(createDefaultsFromSelection({ kind: "domain", ref: "domains/billing", documented: true, domainRef: null })).toEqual({
      kind: "capability",
      parent: "domains/billing",
    });
  });

  it("puts a new element inside a selected capability, or beside one nobody has written", () => {
    expect(
      createDefaultsFromSelection({ kind: "capability", ref: "capabilities/refund", documented: true, domainRef: "domains/billing" }),
    ).toEqual({ kind: "element", parent: "capabilities/refund" });
    expect(
      createDefaultsFromSelection({ kind: "capability", ref: "capabilities/refund", documented: false, domainRef: "domains/billing" }),
    ).toEqual({ kind: "element", parent: "domains/billing" });
  });

  it("suggests a domain with no parent under a selected project", () => {
    expect(createDefaultsFromSelection({ kind: "project", ref: "atlas", documented: true, domainRef: null })).toEqual({
      kind: "domain",
      parent: "",
    });
  });

  it("starts from a capability with no parent when nothing is selected", () => {
    expect(createDefaultsFromSelection(null)).toEqual({ kind: "capability", parent: "" });
  });

  it("starts from the kind the folder still lacks, a project before a domain", () => {
    expect(createDefaultsFromSelection(null, firstKindToMake([]))).toEqual({ kind: "project", parent: "" });
    expect(createDefaultsFromSelection(null, firstKindToMake([{ kind: "project" }]))).toEqual({ kind: "domain", parent: "" });
    expect(firstKindToMake([{ kind: "project" }, { kind: "domain" }])).toBeNull();
    // A folder that keeps domains and no project is already under way.
    expect(firstKindToMake([{ kind: "domain" }])).toBeNull();
  });
});
