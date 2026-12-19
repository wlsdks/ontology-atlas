import { describe, expect, it } from "vitest";

import type { OntologyMapEdge } from "../../OntologyMap";
import { resolveContainsParents } from "./contains-parents";

const contains = (source: string, target: string): Pick<OntologyMapEdge, "kind" | "source" | "target" | "listedOnly"> => ({ source, target, kind: "contains" });

describe("resolveContainsParents", () => {
  it("draws a concept under the one that holds it, whichever order its other containers come in", () => {
    const listed = { ...contains("domain:b", "element:shared"), listedOnly: true as const };
    const holds = contains("capability:c1", "element:shared");
    for (const edges of [[listed, holds], [holds, listed]]) {
      expect(resolveContainsParents(edges).get("element:shared")).toBe("capability:c1");
    }
  });

  it("ignores self-containment and non-containment edges", () => {
    const parents = resolveContainsParents([
      contains("capability:c1", "capability:c1"),
      { source: "domain:b", target: "element:shared", kind: "depends" },
    ]);
    expect(parents.size).toBe(0);
  });
});
