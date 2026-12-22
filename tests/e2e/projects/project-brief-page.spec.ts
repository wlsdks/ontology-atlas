import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { FIXTURE_VAULT } from "../fixture-vault";
import { setTextSize, SMALLEST_WINDOW } from "../page-fit";

const PROJECT_PAGE = "/ko/project/fallback/?slug=storefront&guides=off";
const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
const committed = (days: number) => ({ exists: true, isDir: false, lastChangedAt: daysAgo(days) });
/**
 * Git's answer for the fixture: every document written 20 days ago and every element's code 30, so
 * nothing drifts, except the checkout capability, whose document is six days old and code a day.
 */
const GIT_PATH_CHANGES = {
  ...Object.fromEntries(Object.keys(FIXTURE_VAULT).map((file) => [file, committed(20)])),
  ...Object.fromEntries(Object.values(FIXTURE_VAULT).flatMap((text) => [...text.matchAll(/^path: (.+)$/gm)].map((match) => [match[1], committed(30)]))),
  "capabilities/checkout.md": committed(6),
  "src/features/checkout/service.ts": committed(1),
};

async function openProjectPage(page: Page) {
  await installDesktopRailRuntime(page, {}, undefined, { gitPathChanges: GIT_PATH_CHANGES });
  await mountDesktopVault(page, "ko");
  await page.goto(PROJECT_PAGE);
  await expect(page.getByTestId("project-detail-header")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  // The blocks rise in once; measure them where they stand.
  await page.getByTestId("project-detail-map").evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
}

/**
 * The Overview's real layout. What each block holds, the drift count, the reading state, the
 * inspector and the menu are proven in `ProjectDetailPage.test.tsx`.
 */
test.describe("the Overview reads as a map of the project", () => {
  test.use({ viewport: { width: 1512, height: 982 } });

  test("the header, the legend, the whole map and what to check sit in the first screen at 1280x720 and 1040x720, the relations band right under the map", async ({ page }) => {
    for (const [width, height] of [
      [1280, 720],
      [1040, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      if (width === 1280) await openProjectPage(page);
      // The map takes the height that names what each domain holds; the band follows it whole and may end below the window.
      await expect.poll(async () => {
        const map = (await page.getByTestId("project-detail-map").boundingBox())!;
        const band = (await page.getByTestId("project-detail-relations").boundingBox())!;
        return Math.round(band.y - (map.y + map.height));
      }).toBe(12);
      for (const testId of ["project-detail-header", "project-detail-legend", "project-detail-map", "project-detail-drift"]) {
        const box = (await page.getByTestId(testId).boundingBox())!;
        expect(box.y + box.height, `${testId} ends below the first screen at ${width}`).toBeLessThanOrEqual(height);
      }
      // What to check stays a column beside the map, not a section under it.
      const [map, drift] = [(await page.getByTestId("project-detail-map").boundingBox())!, (await page.getByTestId("project-detail-drift").boundingBox())!];
      expect(drift.x, `what to check falls under the map at ${width}`).toBeGreaterThanOrEqual(map.x + map.width);
    }
  });

  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`the map and the side column share the page with one gap and equal rows at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openProjectPage(page);
      const layout = await page.evaluate(() => {
        const box = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
        const heights = (testId: string) => [...document.querySelectorAll(`[data-testid="${testId}"]`)].map((node) => Math.round(node.getBoundingClientRect().height));
        return {
          body: box("project-detail-body"),
          map: box("project-detail-map"),
          side: box("project-detail-now"),
          changedHeights: heights("project-detail-changed-row"),
        };
      });
      expect(layout.map.left).toBeCloseTo(layout.body.left, 0);
      expect(layout.side.left - layout.map.right, "the map and the side column stand one gap apart").toBeCloseTo(24, 0);
      expect(layout.side.right).toBeCloseTo(layout.body.right, 0);
      expect(Math.round(layout.side.width)).toBe(344);
      expect(new Set(layout.changedHeights).size, "changed rows differ in height").toBeLessThanOrEqual(1);
    });
  }

  test("domains stand as columns of one height whose widths follow their concept counts, every concept one tile", async ({ page }) => {
    await openProjectPage(page);
    const blocks = await page.getByTestId("project-detail-domain-block").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        const tiles = node.querySelectorAll('[data-testid="project-detail-capability-cell"], [data-testid="project-detail-element-tile"]').length;
        return { width: box.width, height: box.height, top: box.top, tiles, total: Number(node.querySelector('[data-testid="project-detail-domain-total"]')?.textContent) };
      }),
    );
    expect(blocks.length).toBeGreaterThan(1);
    const [largest, smallest] = [blocks[0], blocks.at(-1)!];
    expect(largest.total, "the first column is the largest domain").toBe(Math.max(...blocks.map((block) => block.total)));
    expect(new Set(blocks.map((block) => `${block.top}:${block.height}`)).size, "one row of equal columns").toBe(1);
    // The 8px gaps take a few percent; the ratio of two widths is the ratio of their concept totals.
    expect(smallest.width / largest.width).toBeCloseTo(smallest.total / largest.total, 1);
    expect(blocks.map((block) => block.tiles)).toEqual(blocks.map((block) => block.total));
    // Every tile carries a fact under its name.
    const facts = await page.getByTestId("project-detail-tile-fact").evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
    expect(facts).toHaveLength(blocks.reduce((sum, block) => sum + block.tiles, 0));
    expect(facts.every((fact) => fact.length > 0)).toBe(true);
    // The band names the pairs the domains lean on each other through.
    await expect(page.getByTestId("project-detail-relations-total")).toHaveText("7");
    expect(await page.getByTestId("project-detail-relation-pair").evaluateAll((rows) => rows.map((row) => row.getAttribute("aria-label")))).toEqual([
      "주문–정산, 관계 3개",
      "주문–카탈로그, 관계 3개",
      "카탈로그–정산, 관계 1개",
    ]);
  });

  test("the overflow menu opens under its trigger with right edges aligned", async ({ page }) => {
    await openProjectPage(page);
    const trigger = page.getByTestId("project-detail-more");
    await trigger.click();
    const menu = page.getByTestId("project-detail-more-menu");
    await expect(menu).toBeVisible();
    await menu.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
    const [triggerBox, menuBox] = [(await trigger.boundingBox())!, (await menu.boundingBox())!];
    expect(menuBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);
    expect(menuBox.y - (triggerBox.y + triggerBox.height)).toBeLessThan(12);
    expect(Math.abs(menuBox.x + menuBox.width - (triggerBox.x + triggerBox.width))).toBeLessThan(1);
    await expect(page.getByTestId("project-detail-changes-link")).toHaveAttribute("href", /\/changes\/$/);
  });
});

test("the smallest window with larger text gives the description its column, the date under it", async ({ page }) => {
  await page.setViewportSize(SMALLEST_WINDOW);
  await setTextSize(page, "larger");
  await openProjectPage(page);
  const [description, updated] = [(await page.getByTestId("project-detail-description").boundingBox())!, (await page.getByTestId("project-detail-updated").boundingBox())!];
  expect(updated.y).toBeGreaterThanOrEqual(description.y + description.height - 1);
});
