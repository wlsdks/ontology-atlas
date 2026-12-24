import { describe, expect, it } from "vitest";
import { formatAgentPostChangeSyncPacket } from "./agent-readiness";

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
});
