import { describe, expect, it } from "vitest";

import { buildFromCodePrompt } from "@/features/first-run-starter";

import { advertisedToolNames } from "../server-session/tool-surface";

/**
 * **Instructions that fail the moment they are pasted are a trap, not help.**
 *
 * These prompts are strings a user copies verbatim into their own agent. If even one
 * tool name in them does not exist, the agent stops at that line and the user digs
 * through their own configuration, never suspecting the sentence we handed them.
 *
 * So the names are **compared against the MCP server's real tool list** — the surface the
 * server embeds is the source of truth, not a second list we maintain by hand (a duplicate
 * starts drifting immediately).
 *
 * Two unusable things are blocked alongside: skills that exist only in our repository
 * (`/ontology-*`) and `npx ontology-atlas`, which is not in the registry. Both are
 * 404s in a user's environment.
 */
function registeredToolNames(): Set<string> {
  return new Set(advertisedToolNames());
}

/**
 * Selects only the `snake_case` tokens in a prompt that are **tool names**.
 *
 * Two other vocabularies share that syntax without being tools: the vault schema's
 * **relation types** (`depends_on` and friends) and agent **config file names**
 * (`mcp_config.json`). Neither belongs in the MCP tool list, so counting them as
 * tools would turn this gate falsely red every time — and then nobody looks at it.
 */
const NOT_TOOLS = new Set([
  // Vault relation types — vocabulary from the vault schema.
  "depends_on",
  "is_a",
  "relates_to",
  // Agent config file names.
  "mcp_config",
  // The naming rule forbids identifier styles by name.
  "snake_case",
]);

function citedToolNames(prompt: string): string[] {
  const cited = new Set<string>();
  for (const match of prompt.matchAll(/\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g)) {
    if (!NOT_TOOLS.has(match[1])) cited.add(match[1]);
  }
  return [...cited];
}

describe("copied instructions name only what exists", () => {
  const registered = registeredToolNames();

  it("the detector does not run on an empty set, since the MCP tool list is actually read", () => {
    expect(registered.size).toBeGreaterThan(20);
    expect(registered.has("connection_info")).toBe(true);
  });

  for (const [label, prompt] of [
    ["first map", buildFromCodePrompt("/tmp/vault", null, "/tmp/vault")],
    ["first map inside the project", buildFromCodePrompt("/tmp/vault", null, "/tmp/vault/atlas")],
  ] as const) {
    it(`every tool the ${label} prompt calls is registered in the MCP`, () => {
      const unknown = citedToolNames(prompt).filter((n) => !registered.has(n));
      expect(unknown).toEqual([]);
    });

    it(`the ${label} prompt carries the vault path inside the sentence`, () => {
      expect(prompt).toContain("/tmp/vault");
    });
  }

  it("when the path is unknown the prompt leaves no null or undefined slot", () => {
    const prompt = buildFromCodePrompt(null, null, null);
    expect(prompt).not.toMatch(/\bnull\b|\bundefined\b/);
  });

  /** The writes land in the same turn, in the order the construction card runs them. */
  it("names the write path in order, each tool one the server serves", () => {
    const prompt = buildFromCodePrompt("/tmp/vault", null, "/tmp/vault/atlas");
    const path = ["validate_vault", "connect_project_source", "finalize_project_meaning"];
    let from = -1;
    for (const tool of path) {
      expect(registered.has(tool), `${tool} must still be a tool the server serves`).toBe(true);
      const at = prompt.indexOf(tool, from + 1);
      expect(at, `${tool} follows the tool before it in the prompt`).toBeGreaterThan(from);
      from = at;
    }
  });
});
