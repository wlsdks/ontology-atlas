import { describe, expect, it } from "vitest";
import type { TreeInputEdge, TreeInputNode } from "./containment-tree";
import { readDependencyCensus } from "./dependency-census";

const nodes: TreeInputNode[] = [
  { id: "p", label: "P", kind: "project" },
  { id: "d/meaning", label: "Meaning", kind: "domain" },
  { id: "d/agent", label: "Agent", kind: "domain" },
  { id: "d/code", label: "Code", kind: "domain" },
  { id: "c/graph", label: "Graph", kind: "capability" },
  { id: "c/query", label: "Query", kind: "capability" },
  { id: "c/mcp", label: "MCP", kind: "capability" },
  { id: "c/scan", label: "Scan", kind: "capability" },
  { id: "e/tool", label: "Tool", kind: "element" },
];
const contains = (source: string, target: string): TreeInputEdge => ({ source, target, kind: "contains", relationType: "contains" });
const dependsOn = (source: string, target: string): TreeInputEdge => ({ source, target, kind: "depends", relationType: "depends_on" });
const relates = (source: string, target: string): TreeInputEdge => ({ source, target, kind: "depends", relationType: "related_to" });
const tree: TreeInputEdge[] = [
  contains("p", "d/meaning"), contains("p", "d/agent"), contains("p", "d/code"),
  contains("d/meaning", "c/graph"), contains("d/meaning", "c/query"), contains("d/agent", "c/mcp"), contains("d/code", "c/scan"),
  contains("c/mcp", "e/tool"),
];

describe("readDependencyCensus", () => {
  it("counts every dependency once, those between domains, and the directed pairs they join", () => {
    const edges = [
      ...tree,
      dependsOn("c/mcp", "c/graph"), dependsOn("e/tool", "c/graph"), dependsOn("e/tool", "c/graph"),
      dependsOn("c/scan", "c/graph"), dependsOn("c/graph", "c/scan"), dependsOn("c/query", "c/graph"),
      relates("c/mcp", "c/scan"),
    ];
    expect(readDependencyCensus(nodes, edges)).toEqual({ dependencies: 5, betweenDomains: 4, directedPairs: 3 });
  });

  it("states one dependency between two domains as one of each", () => {
    expect(readDependencyCensus(nodes, [...tree, dependsOn("c/mcp", "c/graph")])).toEqual({ dependencies: 1, betweenDomains: 1, directedPairs: 1 });
  });

  it("states a folder with no dependency as zero, related concepts or not", () => {
    expect(readDependencyCensus(nodes, [...tree, relates("c/mcp", "c/graph")])).toEqual({ dependencies: 0, betweenDomains: 0, directedPairs: 0 });
  });

  it("answers the same census for the same edge list without counting again", () => {
    const edges = [...tree, dependsOn("c/mcp", "c/graph")];
    expect(readDependencyCensus(nodes, edges)).toBe(readDependencyCensus(nodes, edges));
  });
});
