import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

const PROJECT_PAGE = "/ko/project/fallback/?slug=storefront&guides=off";
/** A row of domain blocks may leave no blank run wider than this share of the column. */
const MAX_GAP_SHARE = 0.12;

async function openProjectPage(page: Page) {
  await installDesktopRailRuntime(page);
  // The rail that `mountDesktopVault` waits for is hidden below the desktop breakpoint, so the folder opens at a desktop width first.
  const requested = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await mountDesktopVault(page, "ko");
  await page.setViewportSize(requested);
  await page.goto(PROJECT_PAGE);
  await expect(page.getByTestId("project-detail-domains")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  // The blocks rise in once; measure them where they stand.
  await page.getByTestId("project-detail-domains").evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
}

/** Each row of blocks: its edges against the composition's, and the heights of its blocks and tiles. */
async function compositionGeometry(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector('[data-testid="project-detail-composition"]')!.getBoundingClientRect();
    const rows = [...document.querySelectorAll('[data-testid="project-detail-domain-row"]')].map((row) => {
      const blocks = [...row.querySelectorAll('[data-testid="project-detail-domain-block"]')].map((block) => block.getBoundingClientRect());
      return {
        left: Math.min(...blocks.map((box) => box.left)),
        right: Math.max(...blocks.map((box) => box.right)),
        top: Math.min(...blocks.map((box) => box.top)),
        count: blocks.length,
        blockHeights: blocks.map((box) => Math.round(box.height)),
      };
    });
    return { left: section.left, right: section.right, width: section.width, rows };
  });
}

test.describe("the composition spans the page column", () => {
  test("the largest domain and its first capability are in the first screen at 1512x982", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 982 });
    await openProjectPage(page);
    const largest = page.getByTestId("project-detail-domain-block").first();
    const totals = await page.getByTestId("project-detail-domain-total").evaluateAll((nodes) => nodes.map((node) => Number(node.textContent)));
    expect(totals[0], "the first block is the largest domain").toBe(Math.max(...totals));
    const firstCapability = (await largest.getByTestId("project-detail-capability-link").first().boundingBox())!;
    expect(firstCapability.y + firstCapability.height, "the first capability falls below the first screen").toBeLessThanOrEqual(982);
  });

  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`leaves no blank run wider than 12% of the column and keeps blocks in a row level at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openProjectPage(page);
      const g = await compositionGeometry(page);
      for (const [index, row] of g.rows.entries()) {
        const gaps = { "column start to the row": row.left - g.left, "row to the column end": g.right - row.right };
        console.log(`[composition ${width}] row ${index} of ${row.count} gaps ${JSON.stringify(gaps)}`);
        for (const [name, gap] of Object.entries(gaps)) {
          expect(gap / g.width, `${name} is ${Math.round(gap)}px`).toBeLessThanOrEqual(MAX_GAP_SHARE);
        }
        expect(new Set(row.blockHeights).size, "blocks in one row differ in height").toBe(1);
      }
    });
  }

  test("stacks the blocks one per row in a phone-width window, with no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openProjectPage(page);
    const g = await compositionGeometry(page);
    expect(g.rows.every((row) => row.count === 1), "a phone-width row holds more than one domain").toBe(true);
    for (const row of g.rows) expect(row.right).toBeLessThanOrEqual(g.right + 1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
  });
});
