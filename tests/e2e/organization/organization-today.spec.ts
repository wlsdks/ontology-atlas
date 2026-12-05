import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, listDesktopFiles, mountDesktopVault, readDesktopFile } from "../desktop-rail-arrival-harness";
import { FIXTURE_OVERVIEW, FIXTURE_TODAY, stubOrganizationBridge, type OrganizationTodayJson } from "./organization-bridge";
import { AGENT_RUNTIME, ORGANIZATION_FOLDER } from "./organization-screen-harness";

/** A seat, so the folder holds a typed document and opens on Today. */
const SEAT = `---
type: role
title: Engineer
summary: The seat that builds the pilot.
claims: []
---
## Summary

## Open questions

## My reading
`;

/**
 * Today behind the desktop bridge: `organization_today` answers the crate's golden Today of its
 * fixture folder (`organization-bridge.ts`); the folder the app opens holds only what makes it an
 * organization folder, and writes land in the harness's own copy of it.
 */
async function openToday(page: Page, today: OrganizationTodayJson = FIXTURE_TODAY, state = "day") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, { ...ORGANIZATION_FOLDER, "organization/roles/engineer.md": SEAT }, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true, writable: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, { today });
  await mountDesktopVault(page);
  await page.waitForURL(/\/en\/today\/$/);
  await expect(page.getByTestId("today")).toHaveAttribute("data-today-state", state, { timeout: 30_000 });
}

const notes = async (page: Page) => ((await listDesktopFiles(page)) ?? []).filter((file) => file.startsWith("sources/notes/"));

test.describe("Today", () => {
  test("the first risk's row opens its detail beside the list, Escape gives the focus back to that row, and the person's own risk names no one to ask", async ({ page }) => {
    await openToday(page);
    const lead = page.getByTestId("today-risk-row").first();
    await expect(lead).toHaveAttribute("data-index", "0");
    await lead.click();

    const detail = page.getByTestId("today-risk-detail");
    await expect(detail).toHaveAttribute("data-index", "0");
    await expect(page.getByRole("heading", { level: 2, name: FIXTURE_TODAY.risks[0]!.about[0]!.title })).toBeFocused();
    await expect(page.getByTestId("today-risk-open-organization")).toHaveAttribute("href", /\/en\/organization\/\?document=organization%2Fcommitments%2Fledger-access/);

    await page.keyboard.press("Escape");
    await expect(detail).toHaveCount(0);
    await expect(page.getByTestId("today-risk-row").first()).toBeFocused();

    // The sample report is the person's own promise: nobody is named to ask, not even their seat,
    // and there is nothing to copy for asking.
    // Where nothing stands (who decides an escalation), the mark column holds the not-known mark.
    await expect(page.locator('[data-testid="today-risk-row"][data-index="2"]').getByRole("img", { name: "Not known yet" })).toBeVisible();
    const own = page.locator('[data-testid="today-risk-row"][data-index="1"]');
    await expect(own).toContainText("Sample report");
    await expect(own).not.toContainText("Engineer");
    await own.click();
    await expect(detail).toHaveAttribute("data-index", "1");
    await expect(detail).not.toContainText("Engineer");
    await expect(page.getByTestId("today-risk-detail-copy")).toHaveCount(0);
  });

  test("a sentence is kept as a note only by an Enter after its composition has ended, and the toast's Undo takes it back", async ({ page }) => {
    await openToday(page);
    const field = page.getByTestId("today-field");
    const before = await notes(page);
    await field.fill("Finance signs off refunds above 300");

    // The Enter that picks a candidate while a composition is still open keeps nothing.
    for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
      await field.evaluate((input, init) => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));
      }, composing);
    }
    await expect(field).toHaveValue("Finance signs off refunds above 300");
    expect(await notes(page)).toEqual(before);

    await field.press("Enter");
    await expect(field).toHaveValue("");
    await expect.poll(() => notes(page)).toHaveLength(before.length + 1);
    const kept = (await notes(page)).find((file) => !before.includes(file))!;
    expect(await readDesktopFile(page, kept)).toBe("Finance signs off refunds above 300");

    await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => notes(page)).toEqual(before);
  });

  test("a folder where nothing has been read shows no calm day: Today points to Organization", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(page, ORGANIZATION_FOLDER, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
    await stubOrganizationBridge(page, FIXTURE_OVERVIEW, { today: FIXTURE_TODAY });
    await mountDesktopVault(page);
    await page.waitForURL(/\/en\/organization\/$/);

    await page.getByTestId("app-nav-rail-item-today").click();
    await expect(page.getByTestId("today")).toHaveAttribute("data-today-state", "nothing-read");
    await expect(page.getByTestId("today-field")).toHaveCount(0);
    await page.getByTestId("today-to-organization").click();
    await page.waitForURL(/\/en\/organization\/$/);
  });

  test("a day with nothing new and nothing past due says so in one sentence and shows the next five days", async ({ page }) => {
    const ahead = FIXTURE_TODAY.promises.filter((promise) => promise.daysLate === null);
    await openToday(page, { ...FIXTURE_TODAY, risks: [], promises: ahead, new: { ...FIXTURE_TODAY.new, answers: [], total: 0 }, calm: { nextDays: ahead } }, "calm");

    await expect(page.getByRole("heading", { level: 2, name: "Nothing arrived in the last 7 days, and nothing is past due." })).toBeVisible();
    await expect(page.getByTestId("today-next-day")).toHaveCount(6);
    await expect(page.getByTestId("today-next-day").first()).toHaveAttribute("data-day", FIXTURE_TODAY.today);
    await expect(page.getByTestId("today-next-day-promise")).toHaveText(ahead.map((promise) => new RegExp(`^${promise.commitment.title}`)));
    await expect(page.getByTestId("today-new")).toHaveCount(0);
    await expect(page.getByTestId("today-promises")).toHaveCount(0);
  });
});
