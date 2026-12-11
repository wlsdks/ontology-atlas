import { describe, expect, it } from "vitest";
import {
  formatAgentPostChangeSyncPacket,
  validateAgentReadinessToolCall,
} from "./agent-readiness";

describe("agent readiness MCP packets", () => {
  it("builds a focused post-change sync gate made of MCP calls", () => {
    const packet = formatAgentPostChangeSyncPacket();

    expect(packet).toContain("# Post-change ontology sync gate");
    expect(packet).toContain("## Run when");
    expect(packet).toContain(
      "a domain, capability, element, or relation was introduced, renamed, split, merged, or made more explicit",
    );
    expect(packet).toContain(
      "a UI, CLI, MCP, or docs change changes what this codebase is or how an agent should navigate it",
    );
    expect(packet).toContain('"operation": "health"');
    expect(packet).toContain('"operation": "cycles"');
    expect(packet).toContain('"operation": "growth_plan"');
    expect(packet).toContain('"operation": "maintenance_plan"');
    expect(packet).toContain('"tool": "validate_vault"');
    expect(packet).not.toMatch(/\$ATLAS|cli\/src\/index\.mjs|dogfood/);
    expect(packet).toContain("typo-only, comment-only");
  });

  it("validates readiness repair MCP payloads before they are copied", () => {
    expect(
      validateAgentReadinessToolCall({
        tool: "query_ontology",
        arguments: { operation: "relation_check", from: "<from-slug>", to: "<to-slug>", type: "depends_on" },
      }),
    ).toEqual([]);
    expect(
      validateAgentReadinessToolCall({
        tool: "query_ontology",
        arguments: { operation: "maintenance_plan", limit: 20 },
      }),
    ).toEqual([]);
    expect(
      validateAgentReadinessToolCall({
        tool: "list_concepts",
        arguments: { mentions: "<unknown-title-or-slug>" },
      }),
    ).toEqual([]);
  });

  it("rejects readiness repair payload drift", () => {
    expect(
      validateAgentReadinessToolCall({
        tool: "list_concepts",
        arguments: { mentions: " " },
      }),
    ).toEqual(["list_concepts.mentions must be a non-empty string"]);
    expect(
      validateAgentReadinessToolCall({
        tool: "find_orphans",
        arguments: {},
      }),
    ).toEqual(["unsupported readiness MCP tool: find_orphans"]);
    expect(
      validateAgentReadinessToolCall({
        tool: "query_ontology",
        arguments: { operation: "overveiw" },
      }),
    ).toEqual(["unsupported readiness query_ontology operation: overveiw"]);
    expect(
      validateAgentReadinessToolCall({
        tool: "unknown_tool",
        arguments: {},
      }),
    ).toEqual(["unsupported readiness MCP tool: unknown_tool"]);
  });
});
