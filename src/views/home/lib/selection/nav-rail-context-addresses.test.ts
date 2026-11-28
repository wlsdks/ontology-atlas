import { describe, expect, it } from "vitest";
import { navRailContextAddresses } from "./nav-rail-context-addresses";

describe("navRailContextAddresses", () => {
  it("wraps a selected node's document address under the 'docs' key", () => {
    const document = { to: "/$locale/docs/", search: { slug: "capabilities/mcp-server" } } as const;
    expect(navRailContextAddresses(document)).toEqual({ docs: document });
  });

  it("returns null when there is no selection (no document address)", () => {
    expect(navRailContextAddresses(null)).toBeNull();
  });
});
