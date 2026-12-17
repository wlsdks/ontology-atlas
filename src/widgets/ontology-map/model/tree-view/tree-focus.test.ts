import { describe, expect, it } from "vitest";
import { layOutTree } from "../../../../../tests/helpers/view-layouts";
import type { TreeInputEdge, TreeInputNode } from "../containment-tree";
import { readTreeFocus } from "./tree-focus";

const concept = (id: string, kind: TreeInputNode["kind"]): TreeInputNode => ({ id, label: id, kind });
const contains = (parent: string, child: string): TreeInputEdge => ({ source: parent, target: child, kind: "contains", relationType: "contains" });
const dependsOn = (from: string, to: string): TreeInputEdge => ({ source: from, target: to, kind: "depends", relationType: "depends_on" });

describe("readTreeFocus", () => {
  it("lists an element's dependency from the element, not from its capability, and drops one on itself", () => {
    const nodes = [
      concept("domain:d", "domain"),
      concept("capability:a", "capability"),
      concept("capability:b", "capability"),
      concept("element:a1", "element"),
    ];
    const edges = [
      contains("domain:d", "capability:a"),
      contains("domain:d", "capability:b"),
      contains("capability:a", "element:a1"),
      dependsOn("element:a1", "capability:b"),
      dependsOn("element:a1", "capability:b"),
      dependsOn("element:a1", "element:a1"),
    ];
    const model = layOutTree(nodes, edges).model;
    const element = model.indexOf.get("element:a1")!;
    const owner = model.indexOf.get("capability:a")!;
    const target = model.indexOf.get("capability:b")!;

    expect(readTreeFocus(model, element, false).needs).toEqual([target]);
    expect(readTreeFocus(model, element, false).usedBy).toEqual([]);
    expect(readTreeFocus(model, owner, false).needs).toEqual([]);
    expect(readTreeFocus(model, target, true).usedBy).toEqual([element]);
  });

  it("reads a focus path from the parent up to the trunk", () => {
    const model = layOutTree(
      [concept("project:p", "project"), concept("domain:d", "domain"), concept("capability:c", "capability"), concept("element:e", "element")],
      [contains("project:p", "domain:d"), contains("domain:d", "capability:c"), contains("capability:c", "element:e")],
    ).model;
    const at = (id: string) => model.indexOf.get(id)!;

    expect(readTreeFocus(model, at("element:e"), true).path).toEqual([at("capability:c"), at("domain:d"), 0]);
    expect(readTreeFocus(model, 0, false).path).toEqual([]);
  });
});
