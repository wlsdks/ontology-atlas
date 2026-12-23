import { expect, test, type Page } from "@playwright/test";

import { installLibraryWorkHarness, type LibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";
import { stubUnknownRows } from "./unknowns-screen-harness";

/** A question typed beside Unverified ends while the person is elsewhere: its card says so and leads back to it. */

const ROWS = [
  { slug: "capabilities/refund", line: 9, statement: "How a refund is rounded.", state: "unread", paths: [] },
  { slug: "capabilities/checkout", line: 4, statement: "Who owns the currency table?", state: "question", paths: [] },
];
const QUESTION = "Why is that line open?";

const chat = (page: Page) => page.getByTestId("unknowns-agent-dock").getByTestId("acp-chat-panel");
const card = (page: Page) => page.locator('[data-testid="work-run-card"][data-state="open"]');
const sent = async (page: Page, harness: LibraryWorkHarness, method: string) =>
  (await harness.snapshot(page)).calls.filter((call) => call.method === method).length;

async function ask(page: Page, harness: LibraryWorkHarness, question: string) {
  const before = await sent(page, harness, "session/prompt");
  await chat(page).getByRole("textbox").fill(question);
  await page.getByTestId("acp-chat-send").click();
  await expect.poll(() => sent(page, harness, "session/prompt")).toBe(before + 1);
}

async function leave(page: Page) {
  await page.getByTestId("app-nav-rail").getByRole("link", { name: "Map", exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
}

test("a question typed beside Unverified has a card while the person is away, for its answer and for its Stop", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await installLibraryWorkHarness(page, { runtimeId: "claude-acp" });
  await stubUnknownRows(page, ROWS);
  await openFolderFromFirstRun(page, "en");
  await page.goto("/en/changes/?view=unverified&guides=off");
  await page.getByTestId("unknowns-settle").click();
  await expect.poll(() => sent(page, harness, "session/prompt")).toBe(1);
  await harness.answer(page, "Checked.");
  await expect(chat(page)).toHaveAttribute("data-acp-status", "ready");

  await ask(page, harness, QUESTION);
  await expect(card(page)).toHaveCount(0);
  await leave(page);
  await expect(card(page)).toContainText(QUESTION);
  await harness.answer(page, "Because no file names its owner.");
  await expect(card(page).getByTestId("work-run-title")).toHaveText("The answer is ready");
  await card(page).getByTestId("work-run-open-conversation").click();
  await expect(page).toHaveURL(/\/changes\//);
  await expect(chat(page).getByText("Because no file names its owner.")).toBeInViewport();
  await expect(card(page)).toHaveCount(0);

  await ask(page, harness, "And who should decide it?");
  await leave(page);
  await card(page).getByTestId("work-run-stop").click();
  await expect.poll(() => sent(page, harness, "session/cancel"), { message: "Stop on the card reaches the agent" }).toBe(1);
  await expect(card(page)).toHaveCount(0);
});
