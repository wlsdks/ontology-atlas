import { describe, expect, it } from "vitest";
import { leftWithoutAParent } from "./left-without-a-parent";

const contains = (from: string, to: string, listedOnly?: true) => ({ type: "contains" as const, from, to, ...(listedOnly ? { listedOnly } : {}) });

describe("leftWithoutAParent", () => {
  it("names only the concepts no other document holds", () => {
    const edges = [
      contains("capability:checkout", "element:card-form"),
      contains("capability:checkout", "element:draft"),
      contains("domain:order", "element:draft", true),
      contains("domain:order", "capability:checkout"),
      { type: "depends_on" as const, from: "capability:checkout", to: "capability:cart" },
    ];
    expect([...leftWithoutAParent("capability:checkout", edges)]).toEqual(["element:card-form"]);
    expect([...leftWithoutAParent("element:card-form", edges)]).toEqual([]);
  });
});
