import { expect, test, type Page } from "@playwright/test";

import { MEETING_TABLE } from "./meeting-brief-fixture";
import { bridgeState, FIXTURE_DELIVERABLES, FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization } from "./organization-screen-harness";

const WEEKLY = "deliverables/2026-11-25-weekly.md";
const SCOPE = "deliverables/2026-11-20-scope.md";

const row = (page: Page, path: string) => page.locator(`[data-testid="deliverable-row"][data-path="${path}"]`);
/** The evidence a press opened, where the page's width put it: beside the document or under the line. */
const evidence = (page: Page) => page.locator('[data-testid="deliverable-line-panel"]:visible');

/** The first cited place stands inside the window, not merely in the page. */
async function expectFirstSourceInView(page: Page) {
  const first = evidence(page).getByTestId("deliverable-cite").first();
  await expect(first).toBeVisible();
  const box = (await first.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.width).toBeGreaterThan(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeLessThan(view.height);
}

test.describe("organization deliverables", () => {
  test("a deliverable reads with a mark on every line, a pressed line shows what it rests on and opens it in Organization, and the copy stands unavailable, and says why, while a line carries a speaker's words and is released on a document without one", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE });
    await page.getByTestId("app-nav-rail-item-deliverables").click();
    await page.waitForURL(/\/en\/deliverables\/$/);
    await expect(page.getByTestId("deliverables")).toHaveAttribute("data-deliverables-selected", "report", { timeout: 30_000 });

    // The list: the report first, then newest first, the file that breaks its shape with a problem mark.
    await expect(page.locator('[data-testid="deliverable-row"]')).toHaveCount(3);
    expect(await page.locator('[data-testid="deliverable-row"]').evaluateAll((rows) => rows.map((item) => item.getAttribute("data-path")))).toEqual(
      FIXTURE_DELIVERABLES.items.map((item) => item.path),
    );
    await expect(row(page, "deliverables/2026-11-22-field-note.md").getByTestId("deliverable-row-problem")).toBeVisible();
    // A file that breaks its shape has a way back: a turn that rewrites it into the shape, beside Show in Finder.
    await row(page, "deliverables/2026-11-22-field-note.md").click();
    await expect(page.getByTestId("deliverable-problem")).toBeVisible();
    await expect(page.getByTestId("deliverable-fix-shape")).toHaveText("Ask to fix the shape");
    await expect(page.getByTestId("deliverable-reveal")).toBeVisible();
    const weeklyLines = FIXTURE_DELIVERABLES.documents[WEEKLY]!.sections.flatMap((section) => section.lines);
    await expect(row(page, WEEKLY).getByTestId("deliverable-strip").locator("[data-mark]")).toHaveCount(weeklyLines.length);

    await row(page, WEEKLY).click();
    await expect(page.getByTestId("deliverables")).toHaveAttribute("data-deliverables-selected", WEEKLY);
    const lines = page.getByTestId("deliverable-line");
    // A line with no mark and no citation has nothing to show: it is text, not a press.
    const plain = weeklyLines.filter((line) => line.mark === null && (line.cites as unknown[]).length === 0);
    expect(plain.length).toBeGreaterThan(0);
    await expect(lines).toHaveCount(weeklyLines.length - plain.length);
    await expect(page.getByTestId("deliverable-line-plain")).toHaveCount(plain.length);
    await expect(lines.filter({ hasText: "We pay around 450 refunds a month." })).toHaveAttribute("data-mark", "unsupported");

    // A pressed line: the place it cites, its answers, and the way into Organization.
    const approval = lines.filter({ hasText: "A refund approval takes 4 days." });
    await approval.click();
    await expect(approval).toHaveAttribute("aria-pressed", "true");
    await expectFirstSourceInView(page);
    await expect(page.getByTestId("deliverable-evidence-side")).toBeVisible();
    const cite = evidence(page).getByTestId("deliverable-cite");
    await expect(cite).toHaveAttribute("data-state", "unsettled");
    await expect(cite.getByTestId("deliverable-cite-answer")).toHaveCount(2);
    await expect(cite.getByTestId("deliverable-cite-unsettled")).toHaveText("Rule it in Organization and this mark changes");
    await cite.getByTestId("deliverable-cite-open").click();
    await page.waitForURL(/\/en\/organization\//);
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Refund approval");
    await page.goBack();
    await page.waitForURL(/\/en\/deliverables\/$/);

    // The copy is held on the weekly update and names the lines; pressing it reaches the first.
    await row(page, WEEKLY).click();
    const copyButton = page.getByTestId("deliverable-copy");
    await expect(copyButton).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("deliverable-copy-held")).toHaveText("Fix the 2 lines that carry a speaker's words first");
    // Unavailable but not disabled: it takes focus and answers Enter. Playwright clicks only an enabled control.
    // Nothing reaches the clipboard: what was there before stays.
    await page.evaluate(() => navigator.clipboard.writeText("before the press"));
    await copyButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(":focus")).toHaveAttribute("data-testid", "deliverable-line");
    await expect(page.locator(":focus")).toContainText("We pay around 450 refunds a month.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("before the press");

    // The scope carries none: its copy is the Markdown without citations, and says once what a mark is not.
    await row(page, SCOPE).click();
    await expect(page.getByTestId("deliverable-copy-held")).toHaveCount(0);
    await expect(copyButton).not.toHaveAttribute("aria-disabled", "true");
    await copyButton.click();
    await expect(page.getByText("Read it before you send. A mark says what a line rests on, not that it is true.")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.startsWith("# Refunds pilot scope\n\n## ")).toBe(true);
    expect(copied).toContain("- Check every refund above 700 before it is paid.\n");
    expect(copied).not.toContain("[[");
    expect(copied).not.toContain("## Mine");

    // A slot as narrow as the one a docked conversation leaves at 1440 has no side column: the
    // evidence opens under the pressed line, in view.
    await page.setViewportSize({ width: 920, height: 900 });
    await row(page, WEEKLY).click();
    await lines.filter({ hasText: "A refund approval takes 4 days." }).click();
    await expect(page.getByTestId("deliverable-evidence-inline")).toBeVisible();
    await expect(page.getByTestId("deliverable-evidence-side")).toBeHidden();
    await expectFirstSourceInView(page);

    // Reading, pressing and copying start no agent.
    expect((await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send")).toEqual([]);
  });
});
