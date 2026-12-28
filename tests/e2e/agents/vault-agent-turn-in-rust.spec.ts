import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import type { AgentTurnEvent } from "../../../src/shared/lib/llm-connection/agent-turn-protocol";
import { agentTurnPlayerState, installAgentTurnPlayer, releaseAgentTurn } from "../../helpers/agent-turn-player";
import { CODE_CONCEPTS, installCodeReaderRuntime, openConceptOnMap } from "../code-reader-fixture";
import { HARNESS_VAULT_ROOT } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";
import { FIVE, monitorWorld } from "../monitor-sessions-fixture";
import { workRowOf } from "../work-screen-fixture";
import { installWorkStatusBridge } from "../work-status-bridge";

/*
 * The agent panel during a recorded turn and after it, in English and Korean, dark: the pictures the
 * move of the turn to Rust is held to. Each scenario replays the events the Rust runner emits for a
 * turn the TypeScript loop recorded (`src-tauri/crates/vault-agent/src/llm/agent_turn/goldens/event-streams.json`)
 * through the faked app runtime, with one event held so the middle of the turn can be seen, and
 * asserts the rows and answers the recording holds.
 * `AGENT_PANEL_CAPTURES=<folder>` and `AGENT_PANEL_CAPTURE_LABEL=<label>` keep the pictures there.
 */

const GOLDENS = path.resolve(import.meta.dirname, "../../../src-tauri/crates/vault-agent/src/llm/agent_turn/goldens");
/** The folder the recorded turns bound; here it is the opened fixture vault. */
const RECORDED_ROOT = "/Users/person/dev/oh-my-ontology";

const STREAMS = (JSON.parse(readFileSync(path.join(GOLDENS, "event-streams.json"), "utf8")) as { cases: { provider: string; name: string; events: AgentTurnEvent[] }[] }).cases;
const QUESTIONS = (JSON.parse(readFileSync(path.join(GOLDENS, "typescript/turns.json"), "utf8")) as { cases: { provider: string; name: string; question: string }[] }).cases;

function recorded(name: string): { question: string; events: AgentTurnEvent[] } {
  const stream = STREAMS.find((entry) => entry.provider === "anthropic" && entry.name === name);
  const asked = QUESTIONS.find((entry) => entry.provider === "anthropic" && entry.name === name);
  if (!stream || !asked) throw new Error(`no recorded anthropic turn named ${name}`);
  return { question: asked.question, events: JSON.parse(JSON.stringify(stream.events).replaceAll(RECORDED_ROOT, HARNESS_VAULT_ROOT)) as AgentTurnEvent[] };
}

interface Scenario {
  name: string;
  askBeforeEveryWrite: boolean;
  /** The event held until the middle of the turn has been seen. */
  holdBeforeSeq: number;
  /** Stop is pressed in the middle of the turn. */
  stops?: boolean;
  /** How each row the recorded turn draws ends, and what the panel says when a write asks for the setting. */
  rows: string[];
  asksEveryWrite: boolean[];
  /** What the end of the turn shows once it has settled. */
  ended: (page: Page) => Promise<void>;
}

const SCENARIOS: Scenario[] = [
  {
    name: "tool-call-and-citation",
    askBeforeEveryWrite: false,
    holdBeforeSeq: 5,
    rows: ["done"],
    asksEveryWrite: [],
    ended: async (page) => {
      await expect(page.getByTestId("agent-next-step-chip")).toBeVisible();
      await expect(page.getByTestId("agent-citation-chip").first()).toBeVisible();
      await expect(page.getByTestId("agent-turn-receipt")).toBeVisible();
    },
  },
  {
    name: "write-held-preview",
    askBeforeEveryWrite: true,
    holdBeforeSeq: 5,
    rows: ["waits"],
    asksEveryWrite: [true],
    ended: async (page) => {
      await expect(page.getByTestId("agent-tool-approval")).toHaveAttribute("data-approval-status", "pending");
    },
  },
  {
    name: "rate-limited",
    askBeforeEveryWrite: false,
    holdBeforeSeq: 1,
    rows: [],
    asksEveryWrite: [],
    ended: async (page) => {
      await expect(page.getByTestId("agent-error")).toHaveAttribute("data-error-code", "rate-limited");
      await page.getByTestId("agent-error-ask-again").click();
      await expect(page.getByTestId("vault-agent-input")).toHaveValue(recorded("rate-limited").question);
    },
  },
  {
    name: "stopped-during-tool",
    askBeforeEveryWrite: false,
    holdBeforeSeq: 3,
    stops: true,
    rows: ["done"],
    asksEveryWrite: [],
    ended: async (page) => {
      await expect(page.getByTestId("agent-turn")).toHaveAttribute("data-turn-status", "aborted");
      await expect(page.getByTestId("agent-stopped")).toBeVisible();
      await expect(page.getByTestId("vault-agent-input")).toBeFocused();
    },
  },
];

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
        await installAgentTurnPlayer(page, { streams: [turn.events], holdBeforeSeq: scenario.holdBeforeSeq, askBeforeEveryWrite: scenario.askBeforeEveryWrite });
        await openConceptOnMap(page, CODE_CONCEPTS.current, locale);
        await page.getByTestId("map-detail-panel-action-ask-agent").click();
        await page.getByTestId("agent-scope-accept").click();
        await expect(page.getByTestId("vault-agent-panel").getByTestId("talk-sentence")).toContainText("api.anthropic.com");
        await page.getByTestId("vault-agent-input").fill(turn.question);
        await page.getByTestId("vault-agent-input").press("Enter");

        await expect.poll(async () => (await agentTurnPlayerState(page)).holding).toBe(true);
        await expect(page.getByTestId("agent-pending")).toBeVisible();
        if (scenario.holdBeforeSeq > 3) await expect(page.getByTestId("agent-tool-line").first()).toBeVisible();
        await capture(page, scenario.name, "during", locale);

        if (scenario.stops) await page.getByTestId("vault-agent-stop").click();
        else await releaseAgentTurn(page);
        await expect(page.getByTestId("agent-pending")).toHaveCount(0);
        await scenario.ended(page);
        const rows = page.getByTestId("agent-tool-line");
        await expect(rows).toHaveCount(scenario.rows.length);
        for (const [index, outcome] of scenario.rows.entries()) await expect(rows.nth(index)).toHaveAttribute("data-tool-outcome", outcome);
        await expect(page.getByTestId("vault-agent-panel")).not.toContainText("slugs");
        expect((await agentTurnPlayerState(page)).asksEveryWrite).toEqual(scenario.asksEveryWrite);
        await capture(page, scenario.name, "after", locale);
      });
    }
  }
});

test("a turn left on another screen goes on, and its card is found from Needs you", async ({ page }) => {
  const turn = recorded("write-held-preview");
  await installCodeReaderRuntime(page);
  await installAgentTurnPlayer(page, { streams: [turn.events], holdBeforeSeq: 5, askBeforeEveryWrite: true });
  await openConceptOnMap(page, CODE_CONCEPTS.current, "en");
  await page.getByTestId("map-detail-panel-action-ask-agent").click();
  await page.getByTestId("agent-scope-accept").click();
  const input = page.getByTestId("vault-agent-input");
  await input.fill(turn.question);
  await input.press("Enter");
  await expect.poll(async () => (await agentTurnPlayerState(page)).holding).toBe(true);

  await page.getByTestId("app-nav-rail-item-forYou").click();
  await expect(page.getByTestId("for-you")).toBeVisible();
  await releaseAgentTurn(page);
  const card = page.locator('[data-testid="for-you-row"][data-row-kind="ask"]');
  await expect(card).toContainText("Anthropic");
  await expect(card).toHaveAttribute("aria-current", "true");
  await page.getByTestId("for-you-action").click();

  await expect(page.getByTestId("agent-tool-approval")).toHaveAttribute("data-approval-status", "pending");
  await expect(page.getByTestId("agent-turn")).toHaveCount(1);
  await expect(page.getByTestId("agent-tool-line")).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("card-on-return.png"), animations: "disabled" });
  const { requests, cancelled, applied } = await agentTurnPlayerState(page);
  expect([requests.length, cancelled, applied.length]).toEqual([1, 0, 0]);

  await page.getByTestId("agent-tool-approval-cancel").click();
  await input.fill("And the refunds?");
  await page.getByTestId("app-nav-rail-item-forYou").click();
  await expect(page.getByTestId("for-you")).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(input).toHaveValue("And the refunds?");
  await expect(page.getByTestId("agent-turn")).toHaveCount(1);
});

test.describe("Work", () => {
  test.use({ colorScheme: "dark", viewport: { width: 1440, height: 900 } });

  for (const locale of ["en", "ko"] as const) {
    test(`lists the running turn beside the coding agents and stops it, then its card, ${locale}`, async ({ page }) => {
      const turn = recorded("write-held-preview");
      const world = monitorWorld(Date.now(), FIVE.slice(0, 2), HARNESS_VAULT_ROOT);
      await installCodeReaderRuntime(page);
      await installAgentTurnPlayer(page, { streams: [turn.events], holdBeforeSeq: 5, askBeforeEveryWrite: true });
      await installWorkStatusBridge(page, world.rows, world.activity, { over: true, root: HARNESS_VAULT_ROOT, sessions: world.sessions });
      await openConceptOnMap(page, CODE_CONCEPTS.current, locale);
      await page.getByTestId("map-detail-panel-action-ask-agent").click();
      await page.getByTestId("agent-scope-accept").click();
      const input = page.getByTestId("vault-agent-input");
      const ask = async () => {
        await input.fill(turn.question);
        await input.press("Enter");
      };
      const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}-${locale}.png`), animations: "disabled" });
      const stage = page.getByTestId("work-elsewhere-stage");
      await ask();
      await expect.poll(async () => (await agentTurnPlayerState(page)).holding).toBe(true);
      await page.getByTestId("app-nav-rail-item-workStatus").click();
      await workRowOf(page, "Anthropic").getByRole("button").first().click();
      await expect(stage).toHaveAttribute("data-state", "working");
      await shot("work-running");
      await stage.getByTestId("monitor-stop").click();
      // What is open stays when it ends, and its row goes once something else is opened.
      await expect(page.getByTestId("monitor-stop")).toHaveCount(0);
      await expect(stage).toHaveAttribute("data-state", "idle");
      await expect(workRowOf(page, "Anthropic")).toContainText(locale === "en" ? "ended" : "끝남");
      await shot("work-stopped");
      await page.getByTestId("work-new").click();
      await expect(workRowOf(page, "Anthropic")).toHaveCount(0);
      await expect(stage).toHaveCount(0);
      expect((await agentTurnPlayerState(page)).cancelled).toBe(1);

      await page.getByTestId("app-nav-rail-item-map").click();
      await ask();
      await expect(page.getByTestId("agent-tool-approval")).toHaveAttribute("data-approval-status", "pending");
      await page.getByTestId("app-nav-rail-item-workStatus").click();
      const row = workRowOf(page, "Anthropic");
      await expect(row).toHaveAttribute("data-waits", "true");
      await row.getByRole("button").first().click();
      await expect(stage.getByTestId("running-ask-open-there")).toBeVisible();
      await expect(page.getByTestId("monitor-stop")).toHaveCount(0);
      await shot("work-card");
      await page.getByTestId("app-nav-rail-item-forYou").click();
      await expect(page.locator('[data-testid="for-you-row"][data-row-kind="ask"]')).toContainText("Anthropic");
      await page.locator('[data-testid="for-you-row"][data-row-kind="ask"]').click();
      await expect(page.getByTestId("for-you-action")).toBeVisible();
      await shot("needs-you");
    });
  }
});
