import { describe, expect, it } from "vitest";
import { CONCEPT_GROUP_THRESHOLD, groupConceptsByKind } from "./concept-groups";

const concept = (kind: string, index: number) => ({ id: `${kind}:${index}`, label: `${kind} ${index}`, kind });

describe("changed concepts grouped by kind", () => {
  it("keeps a short list as one untitled group in the step's order", () => {
    const concepts = [concept("element", 1), concept("domain", 1), concept("capability", 1)];
    expect(groupConceptsByKind(concepts)).toEqual([{ kind: "", concepts }]);
  });

  it("orders a long mixed list by the map's kinds, each keeping the step's order", () => {
    const concepts = [
      concept("element", 1),
      concept("other", 1),
      ...Array.from({ length: CONCEPT_GROUP_THRESHOLD }, (_, index) => concept("capability", index)),
      concept("domain", 1),
      concept("element", 2),
    ];
    const groups = groupConceptsByKind(concepts);
    expect(groups.map((group) => group.kind)).toEqual(["domain", "capability", "element", "other"]);
    expect(groups[2].concepts.map((item) => item.id)).toEqual(["element:1", "element:2"]);
  });

  it("leaves a long list of one kind untitled", () => {
    const concepts = Array.from({ length: CONCEPT_GROUP_THRESHOLD + 3 }, (_, index) => concept("element", index));
    expect(groupConceptsByKind(concepts)).toHaveLength(1);
  });
});
