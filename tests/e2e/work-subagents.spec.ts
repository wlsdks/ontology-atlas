import { expect, test, type Page } from "@playwright/test";

import { openSubagents, withSubagents } from "./work-subagents-fixture";
import { AGENT_TERMINAL, answeredTalk, openTalk, teller } from "./work-talk-fixture";
import { failOnConsoleNoise } from "./work-status-bridge";

/**
 * The subagents of the open task beside its agent, with the app's answers stubbed: who stands there, and what a press brings to the
 * middle and back. Which of them is done, and what a record holds, is decided and proven in `model/work/subagents.test.ts`.
 */

failOnConsoleNoise();

const card = (page: Page) => page.getByTestId("work-subagents");
const rows = (page: Page) => page.getByTestId("work-subagent");
const record = (page: Page) => page.getByTestId("work-subagent-record");
const terminal = (page: Page) => page.getByTestId("work-agent").locator("textarea.xterm-helper-textarea");

test("names who works beside the agent, and brings the one that is pressed to the middle and back", async ({ page }) => {
  await openSubagents(page);
  await expect(card(page).getByTestId("work-subagents-lead")).toContainText("2 subagents at work");
  await expect(card(page).getByTestId("work-subagents-lead")).toHaveAttribute("aria-current", "true");
  await expect(rows(page)).toHaveText([/^Fit the order tests/, /^Remove the old mail code/, /^Find where the fee is worked out/]);
  expect(await rows(page).evaluateAll((all) => all.map((row) => (row as HTMLElement).dataset.does))).toEqual(["works", "works", "done"]);

  await rows(page).first().getByRole("button").click();
  await expect(record(page).getByTestId("subagent-given")).toContainText("Leave every other expected value alone");
  await expect(record(page).getByTestId("talk-steps")).toHaveCount(4);
  await expect(record(page).getByTestId("talk-steps").nth(1), "it went through later").toContainText("1 failed, then passed");
  await expect(record(page).getByTestId("subagent-now")).toContainText("src/mail/receipt.test.mjs");
  await expect(record(page)).not.toContainText("legacyReceipt");
  await expect(rows(page).first().getByRole("button")).toHaveAttribute("aria-current", "true");

  await rows(page).nth(1).getByRole("button").click();
  await expect(record(page)).toContainText("legacyReceipt");
  await page.keyboard.press("Escape");
  await expect(record(page)).toHaveCount(0);
  await rows(page).first().getByRole("button").click();
  await record(page).getByTestId("work-subagent-back").click();
  await expect(record(page)).toHaveCount(0);
  await expect(terminal(page)).toBeFocused();
});

test("keeps the record that is read as its subagent ends, and goes back from it", async ({ page }) => {
  const talk = await openSubagents(page);
  await rows(page).first().getByRole("button").click();
  await expect(record(page)).toBeVisible();
  const tell = teller(page, talk, AGENT_TERMINAL);
  const over = new Date().toISOString();
  await tell({ kind: "step-became", id: "t6", state: "done", startedAt: over, endedAt: over, returned: "nothing" });
  await expect(record(page).getByTestId("subagent-now")).toHaveCount(0);
  await record(page).getByTestId("work-subagent-back").click();
  await expect(terminal(page)).toBeFocused();
});

test("comes back from a browser tab to the record, and from the record to the terminal, with the keyboard", async ({ page }) => {
  await openSubagents(page);
  await rows(page).first().getByRole("button").click();
  await expect(record(page)).toBeVisible();
  await page.getByTestId("work-add-tab").click();
  await page.getByTestId("work-add-browser").click();
  await expect(page.getByTestId("work-browser-first")).toBeFocused();
  await expect(rows(page).first().getByRole("button"), "the page stands in front of it").not.toHaveAttribute("aria-current", "true");
  await page.getByTestId("work-name").click();
  await expect(record(page).getByTestId("subagent-scroller")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(record(page)).toHaveCount(0);
  await expect(terminal(page)).toBeFocused();
});

test("folds them into one line once the agent rests", async ({ page }) => {
  const rested = withSubagents(answeredTalk("en"), "en", Date.now());
  await openTalk(page, { talk: { ...rested, lines: rested.lines.map((line) => (line.body.kind === "step" && line.body.state === "runs" ? { ...line, body: { ...line.body, state: "done", endedAt: line.body.startedAt } } : line)) } });
  await expect(rows(page)).toHaveCount(0);
  await card(page).getByTestId("work-subagents-fold").click();
  await expect(rows(page)).toHaveCount(3);
});
