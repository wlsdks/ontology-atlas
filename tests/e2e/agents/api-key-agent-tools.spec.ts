import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { CODE_CONCEPTS, installCodeReaderRuntime, openConceptOnMap } from "../code-reader-fixture";

/*
 * The API-key agent's turn through the app's MCP bridge, stubbed as `src-tauri/src/vault_agent_tools.rs`
 * answers it: the model asks for an edit, the bridge receives it (or the card holds it), and the
 * next request carries the server's reply. Rust's allowlist, vault check and audit are proven in
 * its own tests.
 */

interface SurfaceTool { name: string; description: string; inputSchema: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }
const SURFACE = path.resolve(import.meta.dirname, "../../../src-tauri/crates/mcp-server/surface/tools.json");
const TOOLS = (JSON.parse(readFileSync(SURFACE, "utf8")) as SurfaceTool[])
  .filter((tool) => ["get_concepts", "patch_concept", "analyze_repo_structure"].includes(tool.name))
  .map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    readOnly: tool.annotations?.readOnlyHint === true,
    previews: "confirm" in ((tool.inputSchema.properties as Record<string, unknown> | undefined) ?? {}),
  }));

const EDIT = { slug: CODE_CONCEPTS.current, body: "Rounds each invoice line before the total." };
const SERVER_REPLY = `{"ok":true,"slug":"${CODE_CONCEPTS.current}","changed":true}`;

type BridgeWindow = Window & { __bridge: { toolCalls: { name: string; arguments: unknown; agent: unknown }[]; bodies: string[] } };

async function installApiKeyTurn(page: Page, askBeforeEveryWrite: boolean, first: { name: string; input: unknown } = { name: "patch_concept", input: EDIT }) {
  await page.addInitScript(({ tools, first, reply, ask }) => {
    window.localStorage.setItem("atlas.agents.askBeforeEveryWrite", ask ? "on" : "off");
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const bridge = { toolCalls: [] as { name: string; arguments: unknown; agent: unknown }[], bodies: [] as string[] };
    (window as unknown as BridgeWindow).__bridge = bridge;
    const answer = (body: unknown) => ({ status: 200, host: "api.anthropic.com", durationMs: 1, loggedAt: "2026-11-29T00:00:00Z", body: JSON.stringify(body) });
    internals.invoke = (command, args = {}) => {
      if (command === "secret_status") return Promise.resolve({ provider: args.provider, stored: args.provider === "anthropic", last4: "abcd" });
      if (command === "llm_chat_prepare") return Promise.resolve(`request-${bridge.bodies.length}`);
      if (command === "llm_chat_cancel") return Promise.resolve(null);
      if (command === "llm_chat") {
        bridge.bodies.push(String(args.body));
        return Promise.resolve(bridge.bodies.length === 1
          ? answer({ content: [{ type: "tool_use", id: "toolu_1", name: first.name, input: first.input }], stop_reason: "tool_use" })
          : answer({ content: [{ type: "text", text: "Tightened the note." }], stop_reason: "end_turn" }));
      }
      if (command === "vault_agent_tools") return Promise.resolve(tools);
      if (command === "vault_agent_tool_call") {
        bridge.toolCalls.push({ name: String(args.name), arguments: args.arguments, agent: args.agent });
        return Promise.resolve({ text: reply, isError: false, fullChars: reply.length, truncated: false });
      }
      if (command === "vault_agent_tools_close") return Promise.resolve(null);
      if (command === "agent_undo_begin_turn") return Promise.resolve({ turnId: "1", cost: { files: 1, readFiles: 1, readBytes: 1, storedBytes: 1 }, elapsedMs: 0, storeBytes: 1 });
      if (command === "agent_undo_tracks") return Promise.resolve((args.paths as unknown[]).map(() => true));
      if (command === "agent_undo_close_group") return Promise.resolve(0);
      if (command === "agent_undo_end_turn") return Promise.resolve(null);
      if (command === "agent_undo_changes") return Promise.resolve({ conversationId: args.conversationId, groups: [], unrecorded: false });
      return inner(command, args);
    };
  }, { tools: TOOLS, first, reply: SERVER_REPLY, ask: askBeforeEveryWrite });
}

const bridgeState = (page: Page) => page.evaluate(() => (window as unknown as BridgeWindow).__bridge);

async function askForTheEdit(page: Page) {
  await openConceptOnMap(page, CODE_CONCEPTS.current, "en");
  await page.getByTestId("map-detail-panel-action-ask-agent").click();
  await page.getByTestId("agent-scope-accept").click();
  await page.getByTestId("vault-agent-input").fill("Tighten this note.");
  await page.getByTestId("vault-agent-input").press("Enter");
}

test.describe("the API-key agent works the vault through the app's MCP bridge", () => {
  test("an in-vault Markdown edit reaches the server without a card, and its reply rides the next request", async ({ page }) => {
    await installCodeReaderRuntime(page);
    await installApiKeyTurn(page, false);
    await askForTheEdit(page);
    await expect(page.getByTestId("vault-agent-panel").getByText("Tightened the note.")).toBeVisible();
    const state = await bridgeState(page);
    expect(state.toolCalls).toEqual([{ name: "patch_concept", arguments: EDIT, agent: "anthropic" }]);
    expect(state.bodies).toHaveLength(2);
    expect(state.bodies[1]).toContain(JSON.stringify(SERVER_REPLY).slice(1, -1));
    await expect(page.getByTestId("agent-tool-approval")).toHaveCount(0);
  });

  test("with Ask before every write on, the card shows the exact arguments and only Apply sends them", async ({ page }) => {
    await installCodeReaderRuntime(page);
    await installApiKeyTurn(page, true);
    await askForTheEdit(page);
    const card = page.getByTestId("agent-tool-approval");
    await expect(card).toHaveAttribute("data-approval-status", "pending");
    await expect(card.getByTestId("agent-tool-approval-shown")).toHaveText(JSON.stringify(EDIT, null, 2));
    expect((await bridgeState(page)).toolCalls).toEqual([]);
    await card.getByTestId("agent-tool-approval-apply").click();
    await expect(card).toHaveAttribute("data-approval-status", "applied");
    expect((await bridgeState(page)).toolCalls).toEqual([{ name: "patch_concept", arguments: EDIT, agent: "anthropic" }]);
  });

  test("Build from code starts a turn whose construction tool goes through the bridge", async ({ page }) => {
    await installCodeReaderRuntime(page);
    await installApiKeyTurn(page, false, { name: "analyze_repo_structure", input: {} });
    await openConceptOnMap(page, CODE_CONCEPTS.current, "en");
    await page.getByTestId("map-detail-panel-action-ask-agent").click();
    await page.getByTestId("construction-action").click();
    await expect(page.getByTestId("vault-agent-panel").getByText("Tightened the note.")).toBeVisible();
    const state = await bridgeState(page);
    expect(state.toolCalls).toEqual([{ name: "analyze_repo_structure", arguments: {}, agent: "anthropic" }]);
    expect(state.bodies[0]).toContain("Build the map from the connected code");
  });
});
