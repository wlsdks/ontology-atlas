import { expect, test, type Page } from "@playwright/test";

import en from "../../../messages/en.json" with { type: "json" };
import { MEETING_TABLE } from "./meeting-brief-fixture";
import { bridgeState, FIXTURE_OVERVIEW, FIXTURE_REPORT, NOTHING_TO_REPORT } from "./organization-bridge";
import { openOrganization } from "./organization-screen-harness";

/** The commands that start or talk to an agent session. */
const agentCommands = async (page: Page) =>
  (await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send");

const viewOfUrl = (page: Page) => new URL(page.url()).searchParams.get("view");

/** The rail's Deliverables tab, whose first row, Where things stand, is the report and is selected on arrival. */
async function openDeliverables(page: Page) {
  await page.getByTestId("app-nav-rail-item-deliverables").click();
  await page.waitForURL(/\/en\/deliverables\/$/);
  await expect(page.getByTestId("deliverables")).toHaveAttribute("data-deliverables-selected", "report", { timeout: 30_000 });
  await expect(page.getByTestId("deliverable-row-report")).toHaveAttribute("aria-current", "true");
}

test.describe("organization report", () => {
  test("the rail's Deliverables tab shows the report first: paper against practice, few of 400 lines in the page, read in order with Tab, a line opening its document in Organization's list and Back returning, and a Markdown copy, with no agent and no request out", async ({ page }) => {
    // The golden report with its first finding 400 times: a report longer than the window.
    const long = { ...FIXTURE_REPORT, paperAndPractice: Array.from({ length: 400 }, () => FIXTURE_REPORT.paperAndPractice[0]!) };
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE, report: long });
    const outbound: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).hostname !== new URL(page.url()).hostname) outbound.push(request.url());
    });

    // Organization's switch no longer holds the report.
    await expect(page.getByTestId("organization-view-switch").getByRole("radio")).toHaveText(["List", "Org chart", "Before a meeting"]);
    await openDeliverables(page);
    await expect(page.getByTestId("organization-report-title")).toHaveText(/^Organization findings · \d{4}-\d{2}-\d{2}$/);

    const threshold = page.getByTestId("organization-report-line").first();
    await expect(threshold.getByTestId("organization-report-line-open")).toHaveText(/Refund threshold\s*Who decides/);
    const paper = threshold.getByTestId("organization-report-paper");
    const practice = threshold.getByTestId("organization-report-practice");
    await expect(paper.getByTestId("organization-report-answer")).toHaveText("Claims team lead");
    await expect(paper.getByTestId("organization-report-quote")).toContainText("A refund above the threshold is approved by the claims team lead.");
    await expect(practice.getByTestId("organization-report-answer")).toHaveText("Finance lead");
    await expect(practice.getByTestId("organization-report-heard")).toHaveText("Said 1 time, latest 2026-11-12");
    // Wide, paper stands left of practice on one row.
    const [paperBox, practiceBox] = [await paper.boundingBox(), await practice.boundingBox()];
    expect(paperBox!.x + paperBox!.width).toBeLessThan(practiceBox!.x);
    expect(Math.abs(paperBox!.y - practiceBox!.y)).toBeLessThan(2);

    await expect(page.getByTestId("organization-report-section-count").first()).toHaveText("400");
    expect(await page.getByTestId("organization-report-line").count()).toBeLessThan(100);
    // Tab reads past the lines drawn, in order, and Back returns the line to where it stood.
    await threshold.getByTestId("organization-report-line-open").focus();
    for (let step = 0; step < 30; step += 1) await page.keyboard.press("Tab");
    const deep = page.locator('[data-report-line-key="paperAndPractice:30"]');
    await expect(deep).toBeFocused();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/en\/organization\//);
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Refund threshold");
    // The address carried the document once and is dropped as it is read.
    await expect.poll(() => viewOfUrl(page)).toBe("list");
    await expect.poll(() => new URL(page.url()).searchParams.get("doc")).toBeNull();
    await page.goBack();
    await page.waitForURL(/\/en\/deliverables\/$/);
    await expect(page.getByTestId("organization-report-title")).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("organization-copy-report").click();
    await expect(page.getByText("Copied")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^# Organization findings · \d{4}-\d{2}-\d{2}\n\nBased on 3 sources and 39 claims, 2025-06-01 to 2026-11-20\n\n## Where paper and practice differ\n\n### Refund threshold · Who decides\n\n\*\*Paper\*\* · Claims team lead\n\n> A refund above the threshold is approved by the claims team lead\.\n>\n> 2025-06-01 · 2025-06-01-claims-manual\.md\n\n\*\*Practice\*\* · Finance lead\n\n- Said 1 time, latest 2026-11-12\n/);
    expect(copied).toContain("- Ledger access · Finance lead · Due 2026-11-18 · 7 days late");

    expect(await agentCommands(page)).toEqual([]);
    expect(outbound).toEqual([]);
  });

  test("a folder with nothing to report shows the stage on Deliverables, and the address keeps the tab across a reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE, report: NOTHING_TO_REPORT });
    await openDeliverables(page);
    const nothing = page.getByTestId("organization-report-nothing");
    await expect(nothing).toContainText(en.organization.report.nothingTitle);
    await expect(nothing).toContainText(en.organization.report.nothingBody);
    await expect(page.getByTestId("organization-copy-report")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("deliverables")).toHaveAttribute("data-deliverables-selected", "report", { timeout: 30_000 });
    await expect(page.getByTestId("organization-report-nothing")).toBeVisible();
    expect(await agentCommands(page)).toEqual([]);
  });
});
