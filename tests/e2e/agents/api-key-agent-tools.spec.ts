import { expect, test, type Page } from "@playwright/test";

import type { AgentTurnEvent } from "../../../src/shared/lib/llm-connection/agent-turn-protocol";
import { agentTurnPlayerState, installAgentTurnPlayer } from "../../helpers/agent-turn-player";
import { CODE_CONCEPTS, installCodeReaderRuntime, openConceptOnMap } from "../code-reader-fixture";

/*
 * The API-key agent's turn as the app runs it, replayed through the faked runtime: the model asks
 * for an edit, the panel answers the gate by the write policy, and the edit applies at once or waits
 * on the card, whose Apply names the write the app holds. Rust's allowlist, vault check, audit and
 * held writes are proven in its own tests.
 */

const EDIT = { slug: CODE_CONCEPTS.current, body: "Rounds each invoice line before the total." };
const ANSWER = "Tightened the note.";

/** One round that calls `name`, then the answer; `held` makes the app hold the write for the card. */
function turnCalling(name: string, args: Record<string, unknown>, gate: "read" | "write", held = false): AgentTurnEvent[] {
  const target = typeof args.slug === "string" ? args.slug : "";
  return [
    { seq: 1, kind: "sent", roundsUsed: 1, sentChars: 1200, auditCount: 1 },
    { seq: 2, kind: "toolCall", callId: "toolu_1", name, args, gate, previews: false },
    ...(held ? [{ seq: 3, kind: "writeHeld" as const, heldId: "toolu_1-1", callId: "toolu_1", name, args, shown: JSON.stringify(args, null, 2), shownKind: "arguments" as const }] : []),
    {
      seq: 4, kind: "toolResult", callId: "toolu_1", name, args, target, sentChars: 90,
      outcome: held ? "blocked-write" : "ok", summary: target ? `${name} ${target}` : name, applied: gate === "write" && !held,
    },
    { seq: 5, kind: "sent", roundsUsed: 2, sentChars: 2500, auditCount: 2 },
    { seq: 6, kind: "text", paragraphs: [{ text: ANSWER, citations: [] }], grounding: "unread", sources: [], nextStep: null },
    { seq: 7, kind: "done" },
  ];
}

async function askForTheEdit(page: Page) {
  await openConceptOnMap(page, CODE_CONCEPTS.current, "en");
  await page.getByTestId("map-detail-panel-action-ask-agent").click();
  await page.getByTestId("agent-scope-accept").click();
  await page.getByTestId("vault-agent-input").fill("Tighten this note.");
  await page.getByTestId("vault-agent-input").press("Enter");
}

test.describe("the API-key agent works the vault through the turn the app runs", () => {
  test("an in-vault Markdown edit applies without a card, and the turn's answer follows", async ({ page }) => {
    await installCodeReaderRuntime(page);
    await installAgentTurnPlayer(page, { streams: [turnCalling("patch_concept", EDIT, "write")] });
    await askForTheEdit(page);
    await expect(page.getByTestId("vault-agent-panel").getByText(ANSWER)).toBeVisible();
    const state = await agentTurnPlayerState(page);
    expect(state.gateAnswers).toEqual([{ callId: "toolu_1", answer: { kind: "write", apply: true, mayPreview: false } }]);
    expect(state.requests).toEqual([expect.objectContaining({ provider: "anthropic", question: "Tighten this note.", construction: false })]);
    const row = page.getByTestId("agent-tool-line");
    await expect(row).toHaveAttribute("data-tool-outcome", "done");
    await expect(row.getByTestId("agent-tool-concept")).toHaveAttribute("data-slug", CODE_CONCEPTS.current);
    await expect(page.getByTestId("agent-tool-approval")).toHaveCount(0);
  });

  test("with Ask before every write on, the card shows the exact arguments and only Apply sends the held write", async ({ page }) => {
    await installCodeReaderRuntime(page);
    await installAgentTurnPlayer(page, { streams: [turnCalling("patch_concept", EDIT, "write", true)], askBeforeEveryWrite: true });
    await askForTheEdit(page);
    const card = page.getByTestId("agent-tool-approval");
    await expect(card).toHaveAttribute("data-approval-status", "pending");
    await expect(card.getByTestId("agent-tool-approval-shown")).toHaveText(JSON.stringify(EDIT, null, 2));
    const asked = await agentTurnPlayerState(page);
    expect(asked.gateAnswers.map((gate) => gate.answer)).toEqual([{ kind: "write", apply: false, mayPreview: false }]);
    expect(asked.applied).toEqual([]);
    await card.getByTestId("agent-tool-approval-apply").click();
    await expect(card).toHaveAttribute("data-approval-status", "applied");
    const [request] = asked.requests;
    expect((await agentTurnPlayerState(page)).applied).toEqual([
      { vaultPath: request!.vaultPath, conversationId: request!.conversationId, heldId: "toolu_1-1", agent: "anthropic" },
    ]);
  });

  test("Build from code starts a construction turn whose tool is read through the gate", async ({ page }) => {
    await installCodeReaderRuntime(page);
    await installAgentTurnPlayer(page, { streams: [turnCalling("analyze_repo_structure", {}, "read")] });
    await openConceptOnMap(page, CODE_CONCEPTS.current, "en");
    await page.getByTestId("map-detail-panel-action-ask-agent").click();
    await expect(page.getByTestId("construction-action")).toHaveCount(0);
    await page.getByTestId("agent-scope-accept").click();
    await page.getByTestId("construction-action").click();
    await expect(page.getByTestId("vault-agent-panel").getByText(ANSWER)).toBeVisible();
    const state = await agentTurnPlayerState(page);
    expect(state.gateAnswers.map((gate) => gate.answer)).toEqual([{ kind: "read", send: true }]);
    expect(state.requests).toEqual([expect.objectContaining({ construction: true, question: expect.stringContaining("Build the map from the connected code") })]);
  });
});
