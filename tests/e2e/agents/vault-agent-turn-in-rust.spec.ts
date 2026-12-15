import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { CODE_CONCEPTS, installCodeReaderRuntime, openConceptOnMap } from "../code-reader-fixture";
import { HARNESS_VAULT_ROOT } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

/*
 * The agent panel during a recorded turn and after it, in English and Korean, dark: the pictures the
 * move of the turn to Rust is held to. Each scenario is one of the turns the TypeScript loop
 * recorded (`src-tauri/src/llm/agent_turn/goldens/typescript/turns.json`), answered here by stubs
 * of the provider and the tool bridge, with one answer held so the middle of the turn can be seen.
 * `AGENT_PANEL_CAPTURES=<folder>` and `AGENT_PANEL_CAPTURE_LABEL=<label>` keep the pictures there.
 */

const GOLDENS = path.resolve(import.meta.dirname, "../../../src-tauri/src/llm/agent_turn/goldens");
const SURFACE = path.resolve(import.meta.dirname, "../../../src-tauri/crates/mcp-server/surface");
/** The folder the recorded turns bound; here it is the opened fixture vault. */
const RECORDED_ROOT = "/Users/person/dev/oh-my-ontology";

interface RecordedScript {
  answers: { status?: number; body: string }[];
  server?: { text: string; isError?: boolean }[];
}
interface RecordedTurn { provider: string; name: string; question: string; script: RecordedScript }

const RECORDED = (JSON.parse(readFileSync(path.join(GOLDENS, "typescript/turns.json"), "utf8")) as { cases: RecordedTurn[] }).cases;

interface SurfaceTool { name: string; description: string; inputSchema: Record<string, unknown> & { properties?: Record<string, unknown> }; annotations?: { readOnlyHint?: boolean } }
const BRIDGE_TOOLS = (() => {
  const registry = JSON.parse(readFileSync(path.join(SURFACE, "registry.json"), "utf8")) as { constructionTools: string[] };
  const allowed = new Set([...registry.constructionTools, "get_constellation"]);
  return (JSON.parse(readFileSync(path.join(SURFACE, "tools.json"), "utf8")) as SurfaceTool[])
    .filter((tool) => allowed.has(tool.name))
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      readOnly: tool.annotations?.readOnlyHint === true,
      previews: Boolean(tool.inputSchema.properties?.confirm),
    }));
})();

function recorded(name: string): RecordedTurn {
  const found = RECORDED.find((turn) => turn.provider === "anthropic" && turn.name === name);
  if (!found) throw new Error(`no recorded anthropic turn named ${name}`);
  return JSON.parse(JSON.stringify(found).replaceAll(RECORDED_ROOT, HARNESS_VAULT_ROOT)) as RecordedTurn;
}

interface Scenario {
  name: string;
  askBeforeEveryWrite: boolean;
  /** The provider answer (by index) held until the middle of the turn has been seen. */
  holdAnswer?: number;
  /** The tool call (by index) held until the middle of the turn has been seen. */
  holdServer?: number;
  /** Stop is pressed in the middle of the turn, then the held answer is let go. */
  stops?: boolean;
  /** What the end of the turn shows once it has settled. */
  ended: (page: Page) => Promise<void>;
}

const SCENARIOS: Scenario[] = [
  {
    name: "tool-call-and-citation",
    askBeforeEveryWrite: false,
    holdAnswer: 1,
    ended: async (page) => {
      await expect(page.getByTestId("agent-next-step-chip")).toBeVisible();
      await expect(page.getByTestId("agent-citation-chip").first()).toBeVisible();
    },
  },
  {
    name: "write-held-preview",
    askBeforeEveryWrite: true,
    holdAnswer: 1,
    ended: async (page) => {
      await expect(page.getByTestId("agent-tool-approval")).toHaveAttribute("data-approval-status", "pending");
    },
  },
  {
    name: "rate-limited",
    askBeforeEveryWrite: false,
    holdAnswer: 0,
    ended: async (page) => {
      await expect(page.getByTestId("agent-retry-chip")).toBeVisible();
    },
  },
  {
    name: "stopped-during-tool",
    askBeforeEveryWrite: false,
    holdServer: 0,
    stops: true,
    ended: async (page) => {
      await expect(page.getByTestId("agent-turn")).toHaveAttribute("data-turn-status", "aborted");
    },
  },
];

type TurnStubWindow = Window & { __turnStub: { asked: number; served: number; release(): void } };

/** Today's stubs: the provider answers and the tool bridge's replies of the recorded turn. */
async function installRecordedTurn(page: Page, scenario: Scenario, turn: RecordedTurn) {
  await page.addInitScript(({ tools, script, ask, holdAnswer, holdServer }) => {
    window.localStorage.setItem("atlas.agents.askBeforeEveryWrite", ask ? "on" : "off");
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    let release: (() => void) | null = null;
    const state = { asked: 0, served: 0, release: () => { const go = release; release = null; go?.(); } };
    (window as unknown as TurnStubWindow).__turnStub = state;
    const held = <T,>(hold: boolean, value: () => T): Promise<T> => hold
      ? new Promise((resolve) => { release = () => resolve(value()); })
      : Promise.resolve(value());
    internals.invoke = (command, args = {}) => {
      if (command === "secret_status") return Promise.resolve({ provider: args.provider, stored: args.provider === "anthropic", last4: "abcd" });
      if (command === "llm_chat_prepare") return Promise.resolve(`request-${state.asked}`);
      if (command === "llm_chat_cancel") return Promise.resolve(null);
      if (command === "llm_chat") {
        const index = state.asked++;
        const answer = script.answers[index]!;
        return held(index === holdAnswer, () => ({ status: answer.status ?? 200, host: "api.anthropic.com", durationMs: 1, loggedAt: "2026-12-15T00:00:00Z", body: answer.body }));
      }
      if (command === "vault_agent_tools") return Promise.resolve(tools);
      if (command === "vault_agent_tool_call") {
        const index = state.served++;
        const reply = script.server?.[index] ?? { text: "{}" };
        return held(index === holdServer, () => ({ text: reply.text, isError: reply.isError ?? false, fullChars: reply.text.length, truncated: false }));
      }
      if (command === "vault_agent_tools_close") return Promise.resolve(null);
      if (command === "agent_undo_begin_turn") return Promise.resolve({ turnId: "1", cost: { files: 1, readFiles: 1, readBytes: 1, storedBytes: 1 }, elapsedMs: 0, storeBytes: 1 });
      if (command === "agent_undo_tracks") return Promise.resolve((args.paths as unknown[]).map(() => true));
      if (command === "agent_undo_close_group") return Promise.resolve(0);
      if (command === "agent_undo_end_turn") return Promise.resolve(null);
      if (command === "agent_undo_changes") return Promise.resolve({ conversationId: args.conversationId, groups: [], unrecorded: false });
      return inner(command, args);
    };
  }, { tools: BRIDGE_TOOLS, script: turn.script, ask: scenario.askBeforeEveryWrite, holdAnswer: scenario.holdAnswer ?? -1, holdServer: scenario.holdServer ?? -1 });
}

async function capture(page: Page, scenario: string, moment: "during" | "after", locale: string) {
  const panel = page.getByTestId("vault-agent-panel");
  await waitForAnimationsDone(panel.getByTestId("agent-turn"));
  const folder = process.env.AGENT_PANEL_CAPTURES;
  const label = process.env.AGENT_PANEL_CAPTURE_LABEL ?? "run";
  const file = `${label}-${scenario}-${moment}-${locale}.png`;
  const target = folder ? path.join(folder, file) : test.info().outputPath(file);
  mkdirSync(path.dirname(target), { recursive: true });
  await panel.screenshot({ path: target, animations: "disabled", caret: "hide" });
}

test.describe("the agent panel draws a recorded turn", () => {
  test.use({ colorScheme: "dark", viewport: { width: 1280, height: 800 } });

  for (const scenario of SCENARIOS) {
    for (const locale of ["en", "ko"] as const) {
      test(`${scenario.name}, ${locale}: the middle of the turn and its end`, async ({ page }) => {
        const turn = recorded(scenario.name);
        await installCodeReaderRuntime(page);
        await installRecordedTurn(page, scenario, turn);
        await openConceptOnMap(page, CODE_CONCEPTS.current, locale);
        await page.getByTestId("map-detail-panel-action-ask-agent").click();
        await page.getByTestId("agent-scope-accept").click();
        await page.getByTestId("vault-agent-input").fill(turn.question);
        await page.getByTestId("vault-agent-input").press("Enter");

        const stub = () => page.evaluate(() => {
          const { asked, served } = (window as unknown as TurnStubWindow).__turnStub;
          return { asked, served };
        });
        if (scenario.holdAnswer !== undefined) await expect.poll(async () => (await stub()).asked).toBe(scenario.holdAnswer + 1);
        if (scenario.holdServer !== undefined) await expect.poll(async () => (await stub()).served).toBe(scenario.holdServer + 1);
        await expect(page.getByTestId("agent-pending")).toBeVisible();
        if (scenario.holdAnswer !== undefined && scenario.holdAnswer > 0) await expect(page.getByTestId("agent-tool-line").first()).toBeVisible();
        await capture(page, scenario.name, "during", locale);

        if (scenario.stops) await page.getByTestId("vault-agent-stop").click();
        await page.evaluate(() => (window as unknown as TurnStubWindow).__turnStub.release());
        await expect(page.getByTestId("agent-pending")).toHaveCount(0);
        await scenario.ended(page);
        await capture(page, scenario.name, "after", locale);
      });
    }
  }
});
