import { describe, expect, it } from "vitest";
import type { KnowledgeGraphNode } from "../../model";
import { buildOntologyTree } from "./build-tree";
import {
  countMatchedTreeNodes,
  filterTreeByMatches,
  filterTreeByNodeIds,
  filterTreeExcludeKind,
} from "./filter-tree";

const APPROVED_AT = new Date("2026-04-27T00:00:00Z");
const node = (
  id: string,
  title: string,
  kind = "capability",
  names: Pick<KnowledgeGraphNode, "display" | "displayLocales"> = {},
): KnowledgeGraphNode => ({
  id,
  title,
  ...names,
  kind,
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: APPROVED_AT,
  lastApprovedBy: "test",
});
// `buildOntologyTree` infers parents from `contains` edges; this clone only names the intent.
function withParent(n: KnowledgeGraphNode): KnowledgeGraphNode {
  return { ...n };
}

const contains = (id: string, from: string, to: string) => ({
  id,
  from,
  to,
  type: "contains",
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: APPROVED_AT,
  lastApprovedBy: "test",
});

// root
// ├─ child-1 (capability)
// │  └─ grand-1 (element)
// └─ child-2 (capability)
const searchTree = buildOntologyTree(
  [
    node("root", "Project", "project"),
    withParent(node("child-1", "Login")),
    withParent(node("grand-1", "Session", "element")),
    withParent(node("child-2", "Logout")),
  ],
  [contains("e1", "root", "child-1"), contains("e2", "child-1", "grand-1"), contains("e3", "root", "child-2")],
);

describe("filterTreeByMatches", () => {
  it("keeps the matches and the ancestors leading to them, and drops their siblings", () => {
    const r = filterTreeByMatches(searchTree.roots, new Set(["child-1"]));
    expect(r).toHaveLength(1);
    expect(r[0]?.children.map((child) => child.node.id)).toEqual(["child-1"]);
  });

  it("keeps every descendant of a match", () => {
    const r = filterTreeByMatches(searchTree.roots, new Set(["child-1"]));
    expect(r[0]?.children[0]?.children.map((child) => child.node.id)).toEqual(["grand-1"]);
  });

  it("keeps the whole path down to a matched descendant", () => {
    const r = filterTreeByMatches(searchTree.roots, new Set(["grand-1"]));
    expect(r[0]?.node.id).toBe("root");
    expect(r[0]?.children.map((child) => child.node.id)).toEqual(["child-1"]);
    expect(r[0]?.children[0]?.children[0]?.node.id).toBe("grand-1");
  });

  it("returns an empty tree when nothing matched", () => {
    expect(filterTreeByMatches(searchTree.roots, new Set())).toEqual([]);
    expect(filterTreeByMatches(searchTree.roots, new Set(["ghost"]))).toEqual([]);
  });
});

describe("countMatchedTreeNodes", () => {
  it("counts the matched rows, not the ancestors kept for structure", () => {
    expect(countMatchedTreeNodes(searchTree.roots, new Set(["child-1", "child-2"]))).toBe(2);
    expect(countMatchedTreeNodes(searchTree.roots, new Set(["grand-1"]))).toBe(1);
  });

  it("counts 0 for a set of no row in the tree", () => {
    expect(countMatchedTreeNodes(searchTree.roots, new Set())).toBe(0);
    expect(countMatchedTreeNodes(searchTree.roots, new Set(["ghost"]))).toBe(0);
  });
});

describe("filterTreeByNodeIds", () => {
  // root
  // ├─ child-1 (capability)
  // │  └─ grand-1 (element)
  // └─ child-2 (capability)
  const nodes = [
    node("root", "프로젝트", "project"),
    withParent(node("child-1", "로그인")),
    withParent(node("grand-1", "세션", "element")),
    withParent(node("child-2", "로그아웃")),
  ];
  const edges = [
    { id: "e1", from: "root", to: "child-1", type: "contains", projectIds: [], evidenceIds: [], lastApprovedAt: APPROVED_AT, lastApprovedBy: "test" },
    { id: "e2", from: "child-1", to: "grand-1", type: "contains", projectIds: [], evidenceIds: [], lastApprovedAt: APPROVED_AT, lastApprovedBy: "test" },
    { id: "e3", from: "root", to: "child-2", type: "contains", projectIds: [], evidenceIds: [], lastApprovedAt: APPROVED_AT, lastApprovedBy: "test" },
  ];
  const tree = buildOntologyTree(nodes, edges);

  it("returns an empty array for empty ids", () => {
    expect(filterTreeByNodeIds(tree.roots, new Set())).toEqual([]);
  });

  it("keeps changed nodes and ancestors and drops unchanged siblings", () => {
    const r = filterTreeByNodeIds(tree.roots, new Set(["child-1"]));
    expect(r).toHaveLength(1); // root (ancestor)
    expect(r[0]?.node.id).toBe("root");
    expect(r[0]?.children).toHaveLength(1); // Only child-1 (excluding child-2)
    expect(r[0]?.children[0]?.node.id).toBe("child-1");
  });

  it("keeps only the changed descendants of a changed node", () => {
    // Unlike the query filter, an unchanged descendant is hidden even under a changed parent.
    const r = filterTreeByNodeIds(tree.roots, new Set(["child-1"]));
    expect(r[0]?.children[0]?.children).toHaveLength(0);
  });

  it("keeps ancestors and only the changed grandchild when only a grandchild changed", () => {
    const r = filterTreeByNodeIds(tree.roots, new Set(["grand-1"]));
    expect(r).toHaveLength(1); // root
    expect(r[0]?.children).toHaveLength(1); // child-1 (ancestor)
    expect(r[0]?.children[0]?.node.id).toBe("child-1");
    expect(r[0]?.children[0]?.children).toHaveLength(1); // grand-1
    expect(r[0]?.children[0]?.children[0]?.node.id).toBe("grand-1");
  });

  it("unions the ancestor paths of several changed nodes", () => {
    const r = filterTreeByNodeIds(tree.roots, new Set(["child-1", "child-2"]));
    expect(r).toHaveLength(1);
    expect(r[0]?.children.map((c) => c.node.id).sort()).toEqual(["child-1", "child-2"]);
  });

  it("ignores ids missing from the tree", () => {
    const r = filterTreeByNodeIds(tree.roots, new Set(["ghost"]));
    expect(r).toEqual([]);
  });
});

// Prunes the view only; counts never read this output.
describe("filterTreeExcludeKind", () => {
  // root (project)
  // ├─ child-1 (capability)
  // │  └─ grand-1 (element)
  // └─ child-2 (capability)
  const nodes = [
    node("root", "프로젝트", "project"),
    withParent(node("child-1", "로그인", "capability")),
    withParent(node("grand-1", "세션", "element")),
    withParent(node("child-2", "로그아웃", "capability")),
  ];
  const edges = [
    { id: "e1", from: "root", to: "child-1", type: "contains", projectIds: [], evidenceIds: [], lastApprovedAt: APPROVED_AT, lastApprovedBy: "test" },
    { id: "e2", from: "child-1", to: "grand-1", type: "contains", projectIds: [], evidenceIds: [], lastApprovedAt: APPROVED_AT, lastApprovedBy: "test" },
    { id: "e3", from: "root", to: "child-2", type: "contains", projectIds: [], evidenceIds: [], lastApprovedAt: APPROVED_AT, lastApprovedBy: "test" },
  ];
  const tree = buildOntologyTree(nodes, edges);

  it("removes subtrees of the excluded kind", () => {
    const r = filterTreeExcludeKind(tree.roots, "element");
    expect(r).toHaveLength(1); // root
    expect(r[0]?.children).toHaveLength(2);
    const child1 = r[0]?.children.find((c) => c.node.id === "child-1");
    expect(child1?.children).toHaveLength(0);
  });

  it("keeps nodes of other kinds in place", () => {
    const r = filterTreeExcludeKind(tree.roots, "element");
    expect(r[0]?.node.id).toBe("root");
    expect(r[0]?.children.map((c) => c.node.id).sort()).toEqual(["child-1", "child-2"]);
  });

  it("does not mutate the input", () => {
    const beforeIds = tree.roots.map((r) => r.node.id);
    const beforeChildCounts = tree.roots.map((r) => r.children.length);
    filterTreeExcludeKind(tree.roots, "element");
    expect(tree.roots.map((r) => r.node.id)).toEqual(beforeIds);
    expect(tree.roots.map((r) => r.children.length)).toEqual(beforeChildCounts);
    // The source tree still holds the excluded node.
    const child1 = tree.roots[0]?.children.find((c) => c.node.id === "child-1");
    expect(child1?.children).toHaveLength(1);
    expect(child1?.children[0]?.node.id).toBe("grand-1");
  });

  it("returns the same output for the same input", () => {
    const r1 = filterTreeExcludeKind(tree.roots, "element");
    const r2 = filterTreeExcludeKind(tree.roots, "element");
    expect(r1).toEqual(r2);
  });

  it("removes a root of the excluded kind", () => {
    const rootIsElement = [
      node("solo-root", "고아", "element"),
    ];
    const soloTree = buildOntologyTree(rootIsElement, []);
    const r = filterTreeExcludeKind(soloTree.roots, "element");
    expect(r).toEqual([]);
  });

  it("returns the whole tree when the kind is absent", () => {
    const r = filterTreeExcludeKind(tree.roots, "document");
    expect(r).toHaveLength(1);
    expect(r[0]?.children).toHaveLength(2);
    expect(r[0]?.children.find((c) => c.node.id === "child-1")?.children).toHaveLength(1);
  });
});
