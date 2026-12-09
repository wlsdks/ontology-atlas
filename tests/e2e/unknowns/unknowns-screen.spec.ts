import { expect, test } from "@playwright/test";

import { openUnknowns, type Row } from "./unknowns-screen-harness";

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

test.describe("unknowns screen", () => {
  test("shows the three steps, opens on For you, and shows a row's detail", async ({ page }) => {
    await openUnknowns(page, WITH_QUESTIONS);
    await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("data-count", "4");
    await expect(page.getByTestId("unknowns-figure-needsRun")).toHaveAttribute("data-count", "1");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("data-count", "3");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("unknowns-unreadable")).toHaveText("1 document could not be read");
    // The reserved document's unread row is never sent: three of the four are offered.
    await expect(page.getByTestId("unknowns-settle")).toHaveText("Check the next 3 lines against the code");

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
    await expect(detail.getByLabel("Your answer")).toHaveAccessibleDescription(/writes your answer into 청구서 발행 with today's date and no name/);
    await expect(detail.getByTestId("unknowns-show-on-map")).toHaveAttribute("href", /\/en\/topology\/\?p=/);
  });

  test("lists every line in one list, For you first, and each step brings its section's first line", async ({ page }) => {
    await openUnknowns(page, WITH_QUESTIONS);
    await expect(page.getByTestId("unknowns-section")).toHaveText([
      /^For you\s*3 lines in 2 concepts$/,
      /^Needs a run\s*1 line in 1 concept$/,
      /^Not read yet\s*4 lines in 3 concepts$/,
    ]);
    await expect(page.getByRole("option")).toHaveCount(WITH_QUESTIONS.length);

    // Not read yet: its step selects the section's first line, grouped by concept with each count.
    await page.getByTestId("unknowns-figure-unread").click();
    await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveAttribute("data-unknown-key", "capabilities/cart-pricing:20");
    await expect(page.getByTestId("unknowns-detail-next")).toHaveText("The next check reads this line, with this concept's other lines first.");
    await expect(page.getByRole("group", { name: "청구서 발행" }).last().getByRole("option")).toHaveCount(2);
    await expect(page.getByTestId("unknowns-group-count")).toHaveText(["2", "1", "1", "1", "1", "2"]);

    // Down walks on through the section; the detail follows.
    await page.getByTestId("unknowns-list").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("unknowns-detail-statement")).toHaveText("The retry count was not traced.");
    await expect(page.getByTestId("unknowns-detail-next")).toHaveText("A person reserved this document, so the agent leaves this line alone.");

    // Picking For you again returns to the line it showed.
    await page.getByTestId("unknowns-figure-forYou").click();
    await expect(page.getByTestId("unknowns-detail")).toHaveAttribute("data-unknown-state", "raised");
  });

  test("a Needs a run line says what to run, and Record the result sends what the run showed", async ({ page }) => {
    // Without the reservation, the run line's document may be written.
    await openUnknowns(page, WITH_QUESTIONS.filter((row) => row.state !== "raised"));
    await page.getByTestId("unknowns-figure-needsRun").click();
    const detail = page.getByTestId("unknowns-detail");
    await expect(detail).toHaveAttribute("data-unknown-state", "needsRun");
    const field = detail.getByLabel("What the run showed");
    await expect(field).toHaveAccessibleDescription(/Run what this line names, then write what it showed below/);
    await expect(page.getByTestId("unknowns-record-answer")).toHaveText("Record the result");
    await expect(page.getByTestId("unknowns-record-answer")).toBeDisabled();
    await field.fill("The decline takes the retry branch once.");
    await page.getByTestId("unknowns-record-answer").click();
    await expect(page.getByTestId("unknowns-agent-dock")).toHaveAttribute("data-agent-request-kind", "answer");
    await expect(page.getByTestId("unknowns-agent-dock").locator("[data-unknowns-batch]")).toHaveAttribute("data-unknowns-batch", "capabilities/checkout:32");
  });

  test("Copy the questions as a checklist puts the For you lines on the clipboard by concept", async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openUnknowns(page, WITH_QUESTIONS);
    const copy = page.getByTestId("unknowns-copy-questions");
    await expect(copy).toHaveText("Copy the 3 questions as a checklist");
    await expect(copy).toHaveAccessibleDescription(/Markdown checklist, grouped by concept, on the clipboard/);
    await copy.click();
    await expect(page.getByText("Copied 3 questions to the clipboard")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("- [ ] Does a declined card retry once?");
    expect(copied).toContain("- [ ] Does a refund reissue the invoice?");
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

  test("opens on Not read yet without a row for a person, and the check sends the selected concept's rows first", async ({ page }) => {
    await openUnknowns(page, UNREAD_ONLY);
    await expect(page.getByTestId("unknowns-figure-unread")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("unknowns-figure-forYou")).toHaveAttribute("data-count", "0");
    await expect(page.getByTestId("unknowns-settle")).toHaveText("Check the next 3 lines against the code");
    await expect(page.getByTestId("unknowns-settle")).toHaveAccessibleDescription(/reads the code behind each line and rewrites the line in its document/);
    await expect(page.getByTestId("unknowns-transfer")).toHaveText("The coding agent sends requests directly to its provider; Atlas does not record that traffic.");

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
