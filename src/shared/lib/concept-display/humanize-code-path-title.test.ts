import { describe, expect, it } from "vitest";
import { looksLikeCodePath } from "./humanize-code-path-title";

describe("looksLikeCodePath", () => {
  it("recognizes a path with a known extension as a code path", () => {
    expect(looksLikeCodePath("src/widgets/ontology-map/ui/topology-world.ts")).toBe(
      true,
    );
  });

  it("recognizes a path with a known root folder prefix as a code path", () => {
    expect(looksLikeCodePath("cli/src/commands/agent-brief.mjs")).toBe(true);
  });

  it("a path containing whitespace is not a code path", () => {
    expect(looksLikeCodePath("MCP Server")).toBe(false);
  });

  it("a string without a slash is not a code path", () => {
    expect(looksLikeCodePath("readme.md")).toBe(false);
  });

  it("a slash path with no known prefix or extension is not a code path", () => {
    expect(looksLikeCodePath("elements/agent-activity-hooks")).toBe(false);
  });
});
