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
  { slug: "capabilities/checkout", line: 33, statement: "The retry count was not traced.", state: "unread", paths: [] },
  { slug: "capabilities/invoice", line: 12, statement: "The rounding rule was not traced.", state: "unread", paths: [] },
  { slug: "capabilities/invoice", line: 13, statement: "Dated note from 2026-11-19.", state: "unread", paths: [] },
  { slug: "capabilities/invoice", line: 14, statement: "Does a refund reissue the invoice?", state: "question", paths: ["src/billing/refund.ts"] },
];

const UNREAD_ONLY = WITH_QUESTIONS.filter((row) => row.state === "unread" && row.slug !== "capabilities/checkout");

/** 1,500 concepts with two questions each, and an unread line in every tenth: 3,150 rows. */
const CONCEPT_COUNT = 1500;
const conceptSlug = (n: number) => `capabilities/c-${String(n).padStart(4, "0")}`;
const MANY_CONCEPTS: Row[] = Array.from({ length: CONCEPT_COUNT }, (_, n) => [
  { slug: conceptSlug(n), line: 10, statement: `Question ${n}a?`, state: "question", paths: [] },
  { slug: conceptSlug(n), line: 11, statement: `Question ${n}b?`, state: "question", paths: [] },
  ...(n % 10 === 0 ? [{ slug: conceptSlug(n), line: 12, statement: `Unread ${n}.`, state: "unread", paths: [] }] : []),
]).flat();
const QUESTION_KEYS = MANY_CONCEPTS.filter((row) => row.state === "question").map((row) => `${row.slug}:${row.line}`);

async function openUnknowns(page: Page, rows: Row[]) {
  await installDesktopRailRuntime(page, {}, { fast: [RUNTIME], probed: [RUNTIME] });
  await page.addInitScript((answer) => {
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const forYou = answer.rows.filter((row) => row.state === "question" || row.state === "raised").length;
    internals.invoke = (command, args = {}) =>
      command === "recorded_unknowns"
        ? new Promise((resolve) => setTimeout(() => resolve(answer), 40))
        : command === "recorded_unknown_counts"
          ? Promise.resolve({ unread: 0, needsRun: 0, forYou, documentsRead: answer.documentsRead, documentsUnreadable: answer.documentsUnreadable })
          : inner(command, args);
  }, { rows, documentsRead: 14, documentsUnreadable: 1 });
  await mountDesktopVault(page);
  await page.goto("/en/unknowns/?guides=off");
  await expect(page.getByTestId("unknowns")).toHaveAttribute("data-unknowns-state", "rows", { timeout: 30_000 });
}

/** The selected option is `key`, is the one the list names as active, and is on screen. */
async function expectSelectedShown(page: Page, key: string) {
  const selected = page.locator('[role="option"][aria-selected="true"]');
  await expect(selected).toHaveAttribute("data-unknown-key", key);
  await expect(selected).toBeInViewport();
  await expect(page.getByTestId("unknowns-list")).toHaveAttribute("aria-activedescendant", (await selected.getAttribute("id"))!);
}

test.describe("unknowns screen", () => {
  test("shows the three figures, opens on For you, and shows a row's detail", async ({ page }) => {
    await openUnknowns(page, WITH_QUESTIONS);
    await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("data-count", "4");
    await expect(page.getByTestId("unknowns-figure-needsRun")).toHaveAttribute("data-count", "1");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("data-count", "3");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("unknowns-unreadable")).toHaveText("1 document could not be read");
    // The reserved document's unread row is never sent: three of the four are offered.
    await expect(page.getByTestId("unknowns-settle-scope")).toHaveText("Reads the code behind the next 3 lines");

    // The first For you row is the reserved document: only its door.
    const detail = page.getByTestId("unknowns-detail");
    await expect(detail).toHaveAttribute("data-unknown-state", "raised");
    await expect(detail).toContainText("A person reserved this document. Open it to decide.");
    await expect(detail.getByTestId("unknowns-show-on-map")).toHaveCount(0);

    // Down moves to the reserved document's question: the reserved sentence and its door, no field.
    await page.getByTestId("unknowns-list").focus();
    await page.keyboard.press("ArrowDown");
    await expect(detail).toHaveAttribute("data-unknown-state", "question");
    await expect(detail.getByTestId("unknowns-detail-statement")).toHaveText("Does a declined card retry once?");
    await expect(detail.getByTestId("unknowns-detail-reserved")).toHaveText("A person reserved this document. Open it to decide.");
    await expect(detail.getByTestId("unknowns-open-document")).toBeVisible();
    await expect(detail.getByLabel("Your answer")).toHaveCount(0);

    // The next question is in an open document: its detail offers the answer field.
    await page.keyboard.press("ArrowDown");
    await expect(detail.getByTestId("unknowns-detail-statement")).toHaveText("Does a refund reissue the invoice?");
    await expect(detail.getByTestId("unknowns-detail-paths")).toHaveText("src/billing/refund.ts");
    await expect(detail.getByLabel("Your answer")).toBeVisible();
    await expect(detail.getByTestId("unknowns-show-on-map")).toHaveAttribute("href", /\/en\/topology\/\?p=/);
  });

  test("keeps a typed answer in its field, and both actions waiting, until its turn starts", async ({ page }) => {
    await openUnknowns(page, WITH_QUESTIONS);
    await page.locator('[data-unknown-key="capabilities/invoice:14"]').click();
    const field = page.getByLabel("Your answer");
    await field.fill("Yes, a credit note first.");
    await page.getByTestId("unknowns-record-answer").click();

    // The stub never starts the agent, so the request waits in the dock.
    await expect(page.getByTestId("unknowns-agent-dock")).toHaveAttribute("data-agent-request-kind", "answer");
    await expect(field).toHaveValue("Yes, a credit note first.");
    await expect(page.getByTestId("unknowns-record-answer")).toBeDisabled();
    await expect(page.getByTestId("unknowns-settle")).toBeDisabled();
    await expect(page.locator("#unknowns-answer-blocked")).toHaveText("The agent is still working.");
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

  test("renders only the concepts in view, and keeps the selected row rendered and shown", async ({ page }) => {
    await openUnknowns(page, MANY_CONCEPTS);
    const list = page.getByTestId("unknowns-list");
    const options = list.getByRole("option");
    await expect(options.first()).toHaveAttribute("aria-setsize", String(QUESTION_KEYS.length));
    await expect.poll(() => options.count()).toBeLessThan(200);

    // From the last rendered row, Down walks past the window's edge with the active row drawn and shown.
    const edgeKey = (await options.last().getAttribute("data-unknown-key"))!;
    await options.last().click();
    await expectSelectedShown(page, edgeKey);
    await expect(page.locator(`[data-unknown-key="${edgeKey}"]`)).toHaveAttribute("aria-posinset", String(QUESTION_KEYS.indexOf(edgeKey) + 1));
    for (let step = 1; step <= 30; step += 1) {
      await page.keyboard.press("ArrowDown");
      await expectSelectedShown(page, QUESTION_KEYS[QUESTION_KEYS.indexOf(edgeKey) + step]!);
    }

    // The page's end shows the last concept; Down stops on the last row.
    await list.evaluate((element) => {
      let scroller = element.parentElement;
      while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      scroller!.scrollTop = scroller!.scrollHeight;
    });
    const lastTitle = page.getByRole("group", { name: "c-1499" });
    await expect(lastTitle).toBeInViewport();
    await page.locator(`[data-unknown-key="${conceptSlug(1497)}:10"]`).click();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press("ArrowDown");
    await expectSelectedShown(page, QUESTION_KEYS.at(-1)!);
    await expect(options.count()).resolves.toBeLessThan(200);

    // Another figure selects its first row and shows it; coming back shows the row picked here.
    await page.getByTestId("unknowns-figure-unread").click();
    await expectSelectedShown(page, `${conceptSlug(0)}:12`);
    await page.getByTestId("unknowns-figure-forYou").click();
    await expectSelectedShown(page, QUESTION_KEYS.at(-1)!);
  });
});
