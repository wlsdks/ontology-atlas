import { describe, expect, it } from "vitest";
import { topologyFocusAddress, topologyProjectAddress, topologyProjectNodeAddress } from "./topology-address";

describe("topology addresses", () => {
  it("selects a project on the map, never on the ontology view", () => {
    expect(topologyProjectAddress("foo")).toEqual({ to: "/$locale/topology/", search: { p: "foo" } });
  });

  it("addresses the project's own node — the id a click on it selects — so the inspector opens", () => {
    expect(topologyProjectNodeAddress("ontology-atlas")).toEqual({
      to: "/$locale/topology/",
      search: { p: "project:ontology-atlas" },
    });
  });

  it("opens a non-project node in focus mode", () => {
    expect(topologyFocusAddress("capabilities/mcp-server")).toEqual({
      to: "/$locale/topology/",
      search: { mode: "focus", p: "capabilities/mcp-server" },
    });
  });
});
