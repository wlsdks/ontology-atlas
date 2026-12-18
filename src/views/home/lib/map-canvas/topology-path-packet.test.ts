import { describe, expect, it } from "vitest";
import {
  buildTopologyHealthRepairHref,
  formatTopologyPathAgentPacket,
  formatTopologyPathMcpCheck,
} from "./topology-path-packet";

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
