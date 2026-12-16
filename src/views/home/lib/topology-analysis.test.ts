import { describe, expect, it } from "vitest";
import { underCollation } from "../../../../tests/helpers/under-collation";
import {
  buildTopologyHealthRepairHref,
  computeTopologyShortestPath,
  formatTopologyPathAgentPacket,
  formatTopologyPathMcpCheck,
} from "./topology-analysis";

describe("buildTopologyHealthRepairHref", () => {
  it("maps graph ids to canonical builder repair URLs with one outbound grammar", () => {
    expect(buildTopologyHealthRepairHref("domain:views")).toBe(
      "/topology/?p=domain%3Aviews&workbench=edit",
    );
    expect(buildTopologyHealthRepairHref("capabilities/topology-analysis-modes")).toBe(
      "/topology/?p=capability%3Atopology-analysis-modes&workbench=edit",
    );
  });
});

describe("formatTopologyPathMcpCheck", () => {
  it("formats the single agent-facing path MCP check the path chip copies", () => {
    expect(
      formatTopologyPathMcpCheck("domains/views", "capability:topology-analysis-modes"),
    ).toBe(
      'query_ontology({"operation":"path","from":"domains/views","to":"capability:topology-analysis-modes","maxHops":5})',
    );
  });
});

describe("the shortest path's hop count", () => {
  const computeTopologyPathHopCount = (...args: Parameters<typeof computeTopologyShortestPath>) =>
    computeTopologyShortestPath(...args)?.hops ?? null;
  const nodes = [
    { id: "a", title: "A", kind: "domain" },
    { id: "b", title: "B", kind: "capability" },
    { id: "c", title: "C", kind: "element" },
    { id: "isolated", title: "Isolated", kind: "element" },
  ] as unknown as Parameters<typeof computeTopologyShortestPath>[2];
  const edges = [
    { id: "e1", from: "a", to: "b", type: "contains" },
    { id: "e2", from: "b", to: "c", type: "depends_on" },
  ] as unknown as Parameters<typeof computeTopologyShortestPath>[3];

  it("returns 0 for the same node", () => {
    expect(computeTopologyPathHopCount("a", "a", nodes, edges)).toBe(0);
  });

  it("counts the shortest undirected hop distance", () => {
    expect(computeTopologyPathHopCount("a", "b", nodes, edges)).toBe(1);
    expect(computeTopologyPathHopCount("a", "c", nodes, edges)).toBe(2);
    // undirected — reachable against the edge's own direction too.
    expect(computeTopologyPathHopCount("c", "a", nodes, edges)).toBe(2);
  });

  it("returns null when no path connects the two nodes", () => {
    expect(computeTopologyPathHopCount("a", "isolated", nodes, edges)).toBeNull();
  });
});

describe("computeTopologyShortestPath", () => {
  const nodes = [
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d" },
  ] as unknown as Parameters<typeof computeTopologyShortestPath>[2];
  const edges = [
    { id: "edge-a-b", from: "a", to: "b", type: "contains" },
    { id: "edge-b-c", from: "b", to: "c", type: "depends_on" },
    { id: "edge-a-d", from: "a", to: "d", type: "related_to" },
    { id: "edge-d-c", from: "d", to: "c", type: "related_to" },
  ] as unknown as Parameters<typeof computeTopologyShortestPath>[3];

  it("returns the exact ordered nodes and authored edges, not only a hop count", () => {
    expect(computeTopologyShortestPath("a", "c", nodes, edges)).toEqual({
      hops: 2,
      nodeIds: ["a", "b", "c"],
      edgeIds: ["edge-a-b", "edge-b-c"],
      steps: [
        {
          edgeId: "edge-a-b",
          relationType: "contains",
          authoredFrom: "a",
          authoredTo: "b",
          from: "a",
          to: "b",
          reversed: false,
        },
        {
          edgeId: "edge-b-c",
          relationType: "depends_on",
          authoredFrom: "b",
          authoredTo: "c",
          from: "b",
          to: "c",
          reversed: false,
        },
      ],
    });
  });

  it("records reverse traversal without reversing the authored relation", () => {
    const result = computeTopologyShortestPath("c", "a", nodes, edges);
    expect(result?.nodeIds).toEqual(["c", "b", "a"]);
    expect(result?.edgeIds).toEqual(["edge-b-c", "edge-a-b"]);
    expect(result?.steps.map((step) => step.reversed)).toEqual([true, true]);
    expect(result?.steps[0]).toMatchObject({
      authoredFrom: "b",
      authoredTo: "c",
      from: "c",
      to: "b",
    });
  });

  it("uses a deterministic lexical tie-break for equally short paths", () => {
    expect(computeTopologyShortestPath("a", "c", nodes, [...edges].reverse())?.nodeIds).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("breaks the tie between equally short paths the same whatever the machine locale", () => {
    const tiedNodes = [{ id: "a" }, { id: "결제" }, { id: "auth" }, { id: "c" }] as unknown as Parameters<typeof computeTopologyShortestPath>[2];
    const tiedEdges = [
      { id: "edge-a-pay", from: "a", to: "결제", type: "depends_on" },
      { id: "edge-pay-c", from: "결제", to: "c", type: "depends_on" },
      { id: "edge-a-auth", from: "a", to: "auth", type: "depends_on" },
      { id: "edge-auth-c", from: "auth", to: "c", type: "depends_on" },
    ] as unknown as Parameters<typeof computeTopologyShortestPath>[3];
    const route = () => computeTopologyShortestPath("a", "c", tiedNodes, tiedEdges)?.nodeIds;
    expect(underCollation("ko", route)).toEqual(underCollation("en", route));
  });

  it("fails closed for missing endpoints and disconnected nodes", () => {
    expect(computeTopologyShortestPath("missing", "c", nodes, edges)).toBeNull();
    expect(computeTopologyShortestPath("a", "missing", nodes, edges)).toBeNull();
    expect(
      computeTopologyShortestPath(
        "a",
        "c",
        nodes,
        edges.filter((edge) => edge.id === "edge-a-b"),
      ),
    ).toBeNull();
  });
});

describe("formatTopologyPathAgentPacket", () => {
  it("formats a single agent-facing path packet — one MCP check, no proof-checklist ceremony", () => {
    expect(
      formatTopologyPathAgentPacket({
        sourceSlug: "domains/views",
        targetSlug: "capability:topology-analysis-modes",
        sourceTitle: "Views",
        targetTitle: "Topology Analysis Modes",
        hopCount: 2,
        // A `pathFrom=` slug and a map node id normalise to one grammar, linking the live map
        // under the locale.
        locale: "ko",
        labels: {
          title: "Topology path",
          source: "Source",
          target: "Target",
          hops: "Hops",
          hopsUnknown: "no path found",
          sourceOntologyUrl: "Source ontology URL",
          targetOntologyUrl: "Target ontology URL",
          sourceBuilderUrl: "Source builder URL",
          targetBuilderUrl: "Target builder URL",
          mcpCheck: "MCP check",
        },
      }),
    ).toBe(
      [
        "# Topology path",
        "- Source: Views (domains/views)",
        "- Target: Topology Analysis Modes (capabilities/topology-analysis-modes)",
        "- Hops: 2",
        "- Source ontology URL: /ko/topology/?p=domain%3Aviews",
        "- Target ontology URL: /ko/topology/?p=capability%3Atopology-analysis-modes",
        "- Source builder URL: /ko/topology/?p=domain%3Aviews&workbench=edit",
        "- Target builder URL: /ko/topology/?p=capability%3Atopology-analysis-modes&workbench=edit",
        '- MCP check: query_ontology({"operation":"path","from":"domains/views","to":"capabilities/topology-analysis-modes","maxHops":5})',
      ].join("\n"),
    );
  });

  it("falls back to the hopsUnknown label when no path was found", () => {
    const packet = formatTopologyPathAgentPacket({
      sourceSlug: "a",
      targetSlug: "isolated",
      sourceTitle: "A",
      targetTitle: "Isolated",
      hopCount: null,
      labels: {
        title: "Topology path",
        source: "Source",
        target: "Target",
        hops: "Hops",
        hopsUnknown: "no path found",
        sourceOntologyUrl: "Source ontology URL",
        targetOntologyUrl: "Target ontology URL",
        sourceBuilderUrl: "Source builder URL",
        targetBuilderUrl: "Target builder URL",
        mcpCheck: "MCP check",
      },
    });
    expect(packet).toContain("- Hops: no path found");
  });
});
