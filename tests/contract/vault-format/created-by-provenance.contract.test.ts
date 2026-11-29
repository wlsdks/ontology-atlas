import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { buildNewNodeDoc } from "@/entities/docs-vault";
import { VAULT_CREATED_BY_HUMAN } from "@/entities/docs-vault";

/**
 * Value is `human` or `agent:<name>`, shared by the server and the app; normalisation preserves but
 * never invents a value; absence is unknown, not a defect. The server's own write paths, schema
 * and `created_by=` filter are tested in its crates.
 */

const serverNodeIdentity = readFileSync(
  resolve(__dirname, "../../../src-tauri/crates/mcp-server/src/tools/writes/node_identity.rs"),
  "utf8",
);

describe("created_by value convention: the server and the app use the same values", () => {
  it("the human value is `human`", () => {
    expect(VAULT_CREATED_BY_HUMAN).toBe("human");
  });

  it("the server stamps `agent:<name>`, and `agent:unknown` rather than `human` when the name is unknown", () => {
    // The path proves an agent wrote it but not which agent; there is no route that falls back to
    // human. The app's chat panel stamps the same two shapes (below).
    expect(serverNodeIdentity).toContain('format!("agent:{name}")');
    expect(serverNodeIdentity).toContain('"agent:unknown".to_string()');
  });
});

describe("map concept creation: a node a person made", () => {
  it("a directly saved document carries created_by: human", () => {
    const { markdown } = buildNewNodeDoc({
      kind: "capability",
      title: "토큰 발급",
      domain: "auth",
      createdBy: "human",
    });
    expect(markdown).toContain("created_by: human");
  });

  it("the human stamp lives only inside the frontmatter and does not pollute the body", () => {
    const { markdown } = buildNewNodeDoc({
      kind: "domain",
      title: "Auth",
      createdBy: "human",
    });
    const [, frontmatter, body] = markdown.split("---");
    expect(frontmatter).toContain("created_by: human");
    expect(body).not.toContain("created_by");
  });
});

describe("API-key agent writes: the server stamps the provider", () => {
  const bridge = readFileSync(resolve(__dirname, "../../../src-tauri/src/vault_agent_tools.rs"), "utf8");

  it("the app names the provider as the MCP client, so a node it adds is agent:<provider>", () => {
    // The panel writes through the bundled server, whose `created_by` reads the client name
    // (above); a person applying a card is approval, not authorship, and does not flip it to human.
    expect(bridge).toContain('"clientInfo":{"name":program.client');
    expect(bridge).not.toContain('"human"');
  });
});
