/**
 * Connecting a project's code can be undone by a tool of its own.
 *
 * The app, the MCP server and the CLI read one receipt through one crate
 * (`src-tauri/crates/project-source`), whose own tests hold the claims, the hash and the receipt.
 * That each next action names a tool the server runs is a test beside the remedy table,
 * `src-tauri/crates/mcp-server/src/tools/project_source_remedy.rs`.
 */

import { describe, expect, it } from "vitest";

import { advertisedToolNames, surfaceTools } from "../server-session/tool-surface";

describe("diagnosis is executable", () => {
  it("registers the reversal, not just the write", () => {
    expect(advertisedToolNames()).toEqual(expect.arrayContaining(["connect_project_source", "disconnect_project_source"]));
    const connect = surfaceTools().find((tool) => tool.name === "connect_project_source");
    expect(Object.keys(connect?.inputSchema.properties ?? {})).not.toContain("disconnect");
  });
});
