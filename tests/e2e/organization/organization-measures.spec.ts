import { expect, test, type Locator, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { bridgeState, FIXTURE_MEASURES, FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization } from "./organization-screen-harness";

const [FIRST_GOAL] = FIXTURE_MEASURES.goals;
const FIRST = FIRST_GOAL!.measures[0]!;
const NOT_MET = FIXTURE_MEASURES.goals.flatMap((goal) => goal.measures).find((measure) => measure.verdict.kind === "not-met")!;

/** The fixture folder's overview with the measures folder's goals beside its documents, so a goal opens in Organization. */
const OVERVIEW = {
  ...FIXTURE_OVERVIEW,
  documents: [
    ...FIXTURE_OVERVIEW.documents,
    ...FIXTURE_MEASURES.goals.map((goal) => ({ slug: goal.slug, type: "goal", title: goal.title, summary: goal.title, relations: [], openQuestions: [], hasReading: false })),
  ],
};

/** Presses `key` until `target` holds the focus, as a person walks the page; fails after `most` presses. */
async function pressUntilFocused(page: Page, key: string, target: Locator, most: number) {
  for (let press = 0; press < most; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

test.describe("organization measures", () => {
  test("an organization folder's rail reaches Measures, which opens on its first measure, says which is not met, opens a value from the keyboard with its quote and goes to its goal in Organization; a codebase folder's rail has no Measures", async ({ page, browser }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, OVERVIEW);
    await page.getByTestId("app-nav-rail-item-measures").click();
    await page.waitForURL(/\/en\/measures\/$/);
    const screen = page.getByTestId("measures");
    await expect(screen).toHaveAttribute("data-measures-state", "rows", { timeout: 30_000 });

    // Arrival selects the first measure; the row of the one not met says so without a press.
    await expect(screen).toHaveAttribute("data-measures-selected", `${FIRST_GOAL!.slug}#${FIRST.name}`);
    await expect(page.getByTestId("measure-name")).toHaveText(FIRST.name);
    const notMet = page.locator('[data-testid="measure-row"]').filter({ hasText: NOT_MET.name });
    await expect(notMet.getByTestId("measure-verdict-mark")).toHaveText("Not met");

    // The keyboard alone reaches a value: Tab into the list, the arrows move the selection away and
    // back, Tab walks on to the values; its quote and file show, and Escape returns to its row.
    const baseline = FIRST.readings[0]!;
    const rows = page.getByTestId("measure-row");
    const firstRow = rows.first();
    await pressUntilFocused(page, "Tab", firstRow, 40);
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth(1)).toBeFocused();
    await expect(screen).not.toHaveAttribute("data-measures-selected", `${FIRST_GOAL!.slug}#${FIRST.name}`);
    await page.keyboard.press("ArrowUp");
    await expect(firstRow).toBeFocused();
    await expect(screen).toHaveAttribute("data-measures-selected", `${FIRST_GOAL!.slug}#${FIRST.name}`);
    const row = page.locator('[data-testid="measure-value-row"][data-index="0"]');
    await pressUntilFocused(page, "Tab", row, await rows.count() + 2);
    await expect(row).toBeVisible();
    await page.keyboard.press("Enter");
    const reading = page.getByTestId("measure-reading");
    await expect(reading.getByTestId("measure-reading-quote")).toHaveText(`“${baseline.quote}”`);
    await expect(reading.getByTestId("measure-reading-source")).toHaveText(baseline.source.split("/").pop()!);
    await expect(page.getByTestId("measure-reading-value")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(reading).toHaveCount(0);
    await expect(row).toBeFocused();

    // Open in Organization lands on the goal.
    await page.keyboard.press("Enter");
    await reading.getByTestId("measure-reading-open-in-organization").click();
    await page.waitForURL(/\/en\/organization\//);
    await expect(page.getByTestId("organization-detail-title")).toHaveText(FIRST_GOAL!.title);

    // Reading the screen and opening a value start no agent.
    expect((await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send")).toEqual([]);

    // A codebase folder, in a computer of its own: no Measures on the rail.
    const elsewhere = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const codebase = await elsewhere.newPage();
    await codebase.setViewportSize({ width: 1440, height: 900 });
    await installDesktopRailRuntime(codebase);
    await mountDesktopVault(codebase);
    await expect(codebase.getByTestId("app-nav-rail-item-map")).toBeVisible();
    await expect(codebase.getByTestId("app-nav-rail-item-measures")).toHaveCount(0);
    await elsewhere.close();
  });
});
