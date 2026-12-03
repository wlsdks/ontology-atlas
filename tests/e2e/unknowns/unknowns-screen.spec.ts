import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The Unknowns screen behind the desktop bridge, with the folder reader (`recorded_unknowns`)
 * answered by a stub. The stub never resolves `acp_start`, so a sent request stays waiting in the
 * dock and is read from the dock, not from an agent.
 */
const RUNTIME = {
  id: "claude-code", label: "Claude Agent", description: "", website: null, license: null, verified: true,
  icon: null, brandInk: null, launchKind: "npx", state: "ready", cliPath: "/opt/homebrew/bin/claude",
  adapterPath: null, adapterPackage: "@agentclientprotocol/claude-agent-acp", isolated: true,
};

type Row = { slug: string; line: number | null; statement: string; state: string; paths: string[] };

const WITH_QUESTIONS: Row[] = [
  { slug: "capabilities/cart-pricing", line: 20, statement: "The discount order was read from the header only.", state: "unread", paths: ["src/cart/pricing.ts"] },
  { slug: "capabilities/checkout", line: null, statement: "", state: "raised", paths: [] },
  { slug: "capabilities/checkout", line: 31, statement: "Does a declined card retry once?", state: "question", paths: ["src/checkout/approve.ts"] },
  { slug: "capabilities/checkout", line: 32, statement: "Run the approval suite and read which branch the decline takes.", state: "needsRun", paths: [] },
  { slug: "capabilities/invoice", line: 12, statement: "The rounding rule was not traced.", state: "unread", paths: [] },
  { slug: "capabilities/invoice", line: 13, statement: "Dated note from 2026-11-19.", state: "unread", paths: [] },
];

const UNREAD_ONLY = WITH_QUESTIONS.filter((row) => row.state === "unread");

async function openUnknowns(page: Page, rows: Row[]) {
  await installDesktopRailRuntime(page, {}, { fast: [RUNTIME], probed: [RUNTIME] });
  await page.addInitScript((answer) => {
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, args = {}) =>
      command === "recorded_unknowns" ? new Promise((resolve) => setTimeout(() => resolve(answer), 40)) : inner(command, args);
  }, { rows, documentsRead: 14, documentsUnreadable: 1 });
  await mountDesktopVault(page);
  await page.goto("/en/unknowns/?guides=off");
  await expect(page.getByTestId("unknowns")).toHaveAttribute("data-unknowns-state", "rows", { timeout: 30_000 });
}

test.describe("unknowns screen", () => {
  test("shows the three figures, opens on For you, and shows a row's detail", async ({ page }) => {
    await openUnknowns(page, WITH_QUESTIONS);
    await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("data-count", "3");
    await expect(page.getByTestId("unknowns-figure-needsRun")).toHaveAttribute("data-count", "1");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("data-count", "2");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("unknowns-unreadable")).toHaveText("1 documents could not be read");

    // The first For you row is the reserved document: only its door.
    const detail = page.getByTestId("unknowns-detail");
    await expect(detail).toHaveAttribute("data-unknown-state", "raised");
    await expect(detail).toContainText("A person reserved this document. Open it to decide.");
    await expect(detail.getByTestId("unknowns-show-on-map")).toHaveCount(0);

    // Down moves the selection to the question, whose detail offers the answer field.
    await page.getByTestId("unknowns-list").focus();
    await page.keyboard.press("ArrowDown");
    await expect(detail).toHaveAttribute("data-unknown-state", "question");
    await expect(detail.getByTestId("unknowns-detail-statement")).toHaveText("Does a declined card retry once?");
    await expect(detail.getByTestId("unknowns-detail-paths")).toHaveText("src/checkout/approve.ts");
    await expect(detail.getByLabel("Your answer")).toBeVisible();
    await expect(detail.getByTestId("unknowns-show-on-map")).toHaveAttribute("href", /\/en\/topology\/\?p=/);
  });

  test("opens on Not read yet without a row for a person, and Settle sends the selected concept's rows first", async ({ page }) => {
    await openUnknowns(page, UNREAD_ONLY);
    await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("data-count", "0");
    await expect(page.getByTestId("unknowns-settle-scope")).toHaveText("Reads the code behind the next 3 lines");

    await page.locator('[data-unknown-key="capabilities/invoice:13"]').click();
    await expect(page.getByTestId("unknowns-detail-statement")).toHaveText("Dated note from 2026-11-19.");
    await page.getByTestId("unknowns-settle").click();

    const dock = page.getByTestId("unknowns-agent-dock");
    await expect(dock).toBeVisible();
    await expect(dock).toHaveAttribute("data-agent-request-kind", "settle");
    await expect(dock.locator("[data-unknowns-batch]")).toHaveAttribute(
      "data-unknowns-batch",
      "capabilities/invoice:12 capabilities/invoice:13 capabilities/cart-pricing:20",
    );
    await expect(dock.getByTestId("acp-chat-transcript")).toContainText(
      "Settle what these documents say they do not know by reading the code. 3 lines are listed below.",
      { timeout: 30_000 },
    );
  });
});
