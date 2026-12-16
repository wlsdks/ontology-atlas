import { describe, expect, it } from "vitest";
import { isPathLikeTitle } from "./search-rows";

describe("isPathLikeTitle", () => {
  it('detects a file-path-shaped title', () => {
    expect(isPathLikeTitle("mcp/src/ontology-engine.mjs")).toBe(true);
    expect(isPathLikeTitle("mcp/scripts/verify.mjs")).toBe(true);
    expect(isPathLikeTitle("src/widgets/global-search/ui/GlobalSearch.tsx")).toBe(true);
  });

  it('does not mistake an ordinary concept title for a path', () => {
    expect(isPathLikeTitle("MCP Server")).toBe(false);
    expect(isPathLikeTitle("로그인")).toBe(false);
    expect(isPathLikeTitle("Agent Graph Readiness")).toBe(false);
  });

  it('does not treat a slash string without an extension as a path', () => {
    expect(isPathLikeTitle("and/or")).toBe(false);
  });
});
