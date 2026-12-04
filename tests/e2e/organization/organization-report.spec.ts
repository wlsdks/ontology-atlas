import { expect, test, type Page } from "@playwright/test";

import { MEETING_TABLE } from "./meeting-brief-fixture";
import { bridgeState, FIXTURE_OVERVIEW, NOTHING_TO_REPORT } from "./organization-bridge";
import { openOrganization } from "./organization-screen-harness";

/** The commands that start or talk to an agent session. */
const agentCommands = async (page: Page) =>
  (await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send");

const viewOfUrl = (page: Page) => new URL(page.url()).searchParams.get("view");
const pageScroll = (page: Page) => page.getByTestId("organization").evaluate((main) => main.parentElement!.scrollTop);

test.describe("organization report", () => {
  test("Report shows paper against practice, opens a line and comes back to the same place, and copies as Markdown, with no agent and no request out", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE });
    const outbound: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).hostname !== new URL(page.url()).hostname) outbound.push(request.url());
    });

    const opener = page.getByTestId("organization-view-report");
    await opener.click();
    await expect(opener).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => viewOfUrl(page)).toBe("report");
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

    const late = page.getByTestId("organization-report-section").filter({ hasText: "Promises past due" }).getByTestId("organization-report-line-open");
    await late.scrollIntoViewIfNeeded();
    const left = await pageScroll(page);
    expect(left).toBeGreaterThan(0);
    await late.click();
    await expect(page.getByTestId("organization-detail-title")).toHaveText("Ledger access");
    await expect.poll(() => viewOfUrl(page)).toBe("list");
    await page.getByTestId("organization-back-to-report").click();
    await expect.poll(() => viewOfUrl(page)).toBe("report");
    await expect(late).toBeFocused();
    expect(await pageScroll(page)).toBe(left);

    await page.getByTestId("organization-copy-report").click();
    await expect(page.getByText("Copied")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^# Organization findings · \d{4}-\d{2}-\d{2}\n\nBased on 3 sources and 35 claims, 2025-06-01 to 2026-11-20\n\n## Where paper and practice differ\n\n### Refund threshold · Who decides\n\n\*\*Paper\*\* · Claims team lead\n\n> A refund above the threshold is approved by the claims team lead\.\n>\n> 2025-06-01 · 2025-06-01-claims-manual\.md\n\n\*\*Practice\*\* · Finance lead\n\n- Said 1 time, latest 2026-11-12\n/);
    expect(copied).toContain("- Ledger access · Finance lead · Due 2026-11-18 · 7 days late");

    expect(await agentCommands(page)).toEqual([]);
    expect(outbound).toEqual([]);
  });

  test("a folder with nothing to report shows the stage, and the address keeps Report across a reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, FIXTURE_OVERVIEW, { meeting: MEETING_TABLE, report: NOTHING_TO_REPORT });
    await page.getByTestId("organization-view-report").click();
    const nothing = page.getByTestId("organization-report-nothing");
    await expect(nothing).toContainText("Nothing to report yet.");
    await expect(nothing).toContainText("It fills as accounts differ, documents fall out of date and promises pass their date.");
    await expect(page.getByTestId("organization-copy-report")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-view", "report", { timeout: 30_000 });
    await expect(page.getByTestId("organization-report-nothing")).toBeVisible();
    expect(await agentCommands(page)).toEqual([]);
  });
});
