import { expect, test, type Page } from "@playwright/test";

import { openResting, type RestingWork } from "./work-rests-fixture";

/**
 * The line that holds a project's resting tasks, drawn: how it stands closed and open, the move into it under a clock
 * that goes on, and the choice of the time. Which task rests is proven in `src/views/work-status/model/work/put-away.test.ts`.
 */

const SHOP: readonly RestingWork[] = [
  { branch: "feat/basket", name: "Tidy the basket", endedAgo: null },
  { branch: "feat/order-search", name: "Search the orders", endedAgo: 1, files: 3 },
  { branch: "fix/pay-retry", name: "Space out payment retries", endedAgo: 12, commits: 1 },
  { branch: "fix/photo-size", name: "Photo size", endedAgo: 120, files: 6 },
  { branch: "fix/login-words", name: "Words of the login error", endedAgo: 180 },
  { branch: "feat/coupon", name: "Coupon field", endedAgo: 300 },
  { branch: "fix/menu-keys", name: "Menu by keyboard", endedAgo: 480 },
  { branch: "chore/footer", name: "Footer links", endedAgo: 1_560 },
  { branch: "feat/reviews", name: "Sort the reviews", endedAgo: 2_940, files: 2 },
  { branch: "perf/first-screen", name: "First screen", endedAgo: 4_380 },
];
const PROJECTS = { "/Users/probe/shop-web": SHOP, "/Users/probe/design-kit": [{ branch: "fix/table-gap", name: "Table gap", endedAgo: 240 }] };

const rowsIn = (page: Page) => page.getByTestId("work-project-group").first().getByTestId("work-row");
const line = (page: Page) => page.getByTestId("work-rest-line");
const lows = (page: Page) => page.getByTestId("work-project-group").first().getByTestId("work-rest-row");
/** The list looks at its clock every five seconds. */
const NEXT_LOOK = { timeout: 10_000 };

for (const [width, height] of [[1728, 1085], [1920, 1050]] as const) {
  test(`holds what rests in one line that opens in place, at ${width}`, async ({ page }, testInfo) => {
    await openResting(page, PROJECTS, { width, height });
    await expect(line(page)).toHaveText("7 resting tasks");
    await expect(rowsIn(page)).toHaveCount(3);
    await expect(page.getByTestId("work-project-group").last().getByTestId("work-rest-row"), "one alone needs no line").toHaveText("Table gap4 h ago");
    await page.screenshot({ path: testInfo.outputPath(`closed-${width}.png`) });
    await line(page).focus();
    await page.keyboard.press("Enter");
    await expect(line(page)).toHaveAttribute("aria-expanded", "true");
    await expect(lows(page)).toHaveText(["Photo size2 h ago6 files to commit", "Words of the login error3 h ago", "Coupon field5 h ago", "Menu by keyboard8 h ago", "Footer links1 day ago", "Sort the reviews2 days ago2 files to commit", "First screen3 days ago"]);
    await page.keyboard.press("Tab");
    await expect(lows(page).first().getByRole("button")).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath(`open-${width}.png`) });
    await page.reload();
    await expect(line(page), "it stays as it was left").toHaveAttribute("aria-expanded", "true");
  });
}

test("puts a task away as its time is over, but not under the hand", async ({ page }) => {
  const { later } = await openResting(page, PROJECTS, { width: 1728, height: 1085 });
  await expect(rowsIn(page)).toHaveCount(3);
  await line(page).focus();
  await page.keyboard.press("Shift+Tab");
  await later(55);
  await expect(rowsIn(page).nth(2), "the clock went on").toContainText("1 h ago", NEXT_LOOK);
  await expect(rowsIn(page)).toHaveCount(3);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(rowsIn(page)).toHaveCount(2);
  await expect(line(page)).toHaveText("8 resting tasks");
});

test("takes another time from the menu, and keeps every row in full under Never", async ({ page }) => {
  await openResting(page, PROJECTS, { width: 1728, height: 1085 });
  await page.getByTestId("work-list-options").click();
  const after = (name: string) => page.getByRole("menuitemradio", { name, exact: true });
  await expect(after("After an hour")).toHaveAttribute("aria-checked", "true");
  await after("After a day").press("Enter");
  await expect(line(page)).toHaveText("3 resting tasks");
  await after("Never").click();
  await expect(line(page)).toHaveCount(0);
  await expect(rowsIn(page)).toHaveCount(10);
});

test("keeps a task in the list from its card, and lets it go again", async ({ page }) => {
  await openResting(page, PROJECTS, { width: 1728, height: 1085 });
  await line(page).click();
  await lows(page).filter({ hasText: "Photo size" }).click({ button: "right" });
  await page.getByRole("button", { name: "Keep in list" }).click();
  await expect(rowsIn(page).filter({ hasText: "Photo size" })).toBeVisible();
  await expect(line(page)).toHaveText("6 resting tasks");
  await page.getByRole("button", { name: "Put away at rest" }).click();
  await expect(line(page)).toHaveText("7 resting tasks");
});

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("lowers the row, carries it to the line and shuts the line over it without a leap", async ({ page }) => {
    const { later } = await openResting(page, PROJECTS, { width: 1728, height: 1085 });
    await expect(line(page)).toHaveText("7 resting tasks");
    await page.mouse.move(1_000, 600);
    await page.evaluate(() => {
      const seen: { atMs: number; tops: Record<string, number> }[] = [];
      (window as unknown as { __seen: typeof seen }).__seen = seen;
      const pane = document.querySelector('[data-testid="work-rows"]')!;
      const look = (atMs: number) => {
        const top = (selector: string) => pane.querySelector(selector)?.getBoundingClientRect().top;
        const tops = { plate: top("[data-put-away-plate]"), above: top('[data-glide="feat-order-search"]'), line: top('[data-testid="work-rest-line"]'), next: pane.querySelectorAll('[data-testid="work-project-group"]')[1]!.getBoundingClientRect().top };
        seen.push({ atMs, tops: Object.fromEntries(Object.entries(tops).filter(([, value]) => value !== undefined)) as Record<string, number> });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await later(50);
    await expect(page.locator("[data-put-away-plate]")).toHaveCount(1, NEXT_LOOK);
    await expect(rowsIn(page)).toHaveCount(2);
    await expect(line(page)).toHaveText("8 resting tasks");
    await expect(lows(page), "what went is named for a while").toHaveText(["Space out payment retries1 h ago"]);
    await expect(lows(page)).toHaveCount(0);
    const seen = await page.evaluate(() => (window as unknown as { __seen: { atMs: number; tops: Record<string, number> }[] }).__seen);
    // Faster than any part of the move travels, for the time a frame took.
    const LEAP_PX_PER_MS = 1;
    const leaps = seen.slice(1).flatMap(({ atMs, tops }, index) => Object.entries(tops).flatMap(([part, top]) => {
      const before = seen[index]!;
      const by = Math.abs(top - (before.tops[part] ?? top));
      return by > 2 + LEAP_PX_PER_MS * Math.max(16, atMs - before.atMs) ? [`${part} ${by} px in ${atMs - before.atMs} ms`] : [];
    }));
    expect(leaps).toEqual([]);
  });
});
