import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

const PROJECT_PAGE = "/ko/project/fallback/?slug=storefront&guides=off";
/** The page column's padding is the only blank run the map may leave beside it. */
const EDGE_TOLERANCE_PX = 1;

async function openProjectPage(page: Page) {
  await installDesktopRailRuntime(page);
  // The rail that `mountDesktopVault` waits for is hidden below the desktop breakpoint, so the folder opens at a desktop width first.
  const requested = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await mountDesktopVault(page, "ko");
  await page.setViewportSize(requested);
  await page.goto(PROJECT_PAGE);
  await expect(page.getByTestId("project-detail-treemap")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  // The blocks rise in once; measure them where they stand.
  await page.getByTestId("project-detail-treemap").evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
}

/** The map's box, each block's and each cell's, in page coordinates. */
async function treemapGeometry(page: Page) {
  return page.evaluate(() => {
    const rect = (node: Element) => {
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    };
    const treemap = document.querySelector('[data-testid="project-detail-treemap"]')!;
    return {
      treemap: rect(treemap),
      // A "+N domains" block tiles the map like a domain; a "+N" cell sits among the cells.
      blocks: [...treemap.querySelectorAll('[data-testid="project-detail-domain-block"], [data-testid="project-detail-fold-domains"]')].map((block) => ({
        ...rect(block),
        header: block.querySelector("header") ? rect(block.querySelector("header")!) : null,
        cells: [...block.querySelectorAll('[data-testid="project-detail-capability-cell"], [data-testid="project-detail-fold-cell"]')].map(rect),
      })),
    };
  });
}

test.describe("the composition map fills its column", () => {
  test("the largest domain and its first capability are in the first screen at 1512x982", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 982 });
    await openProjectPage(page);
    const largest = page.getByTestId("project-detail-domain-block").first();
    const totals = await page.getByTestId("project-detail-domain-total").evaluateAll((nodes) => nodes.map((node) => Number(node.textContent)));
    expect(totals[0], "the first block is the largest domain").toBe(Math.max(...totals));
    const firstCapability = (await largest.getByTestId("project-detail-capability-cell").first().boundingBox())!;
    expect(firstCapability.y + firstCapability.height, "the first capability falls below the first screen").toBeLessThanOrEqual(982);
  });

  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    test(`blocks tile the map edge to edge and cells stay inside their block at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openProjectPage(page);
      const g = await treemapGeometry(page);
      const edges = {
        left: Math.min(...g.blocks.map((block) => block.left)) - g.treemap.left,
        right: g.treemap.right - Math.max(...g.blocks.map((block) => block.right)),
        top: Math.min(...g.blocks.map((block) => block.top)) - g.treemap.top,
        bottom: g.treemap.bottom - Math.max(...g.blocks.map((block) => block.bottom)),
      };
      console.log(`[treemap ${width}] ${g.blocks.length} blocks, edge runs ${JSON.stringify(edges)}`);
      for (const [side, run] of Object.entries(edges)) expect(Math.abs(run), `the map leaves ${Math.round(run)}px blank at its ${side}`).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      for (const block of g.blocks) {
        for (const cell of block.cells) {
          expect(cell.left).toBeGreaterThanOrEqual(block.left);
          expect(cell.right).toBeLessThanOrEqual(block.right + EDGE_TOLERANCE_PX);
          expect(cell.bottom).toBeLessThanOrEqual(block.bottom + EDGE_TOLERANCE_PX);
        }
      }
    });
  }

  test("at the larger text size every header clears its first row and every cell keeps the floor at 1440x900", async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem("atlas.appearance.text-size", "larger"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openProjectPage(page);
    expect(await page.evaluate(() => document.documentElement.dataset.textSize)).toBe("larger");
    const g = await treemapGeometry(page);
    // The cell floor is 64x40 CSS px at 16px rem; at 125% it is 80x50.
    const floor = { width: 80, height: 50 };
    for (const block of g.blocks) {
      if (!block.header) continue;
      for (const cell of block.cells) {
        expect(cell.top, "a cell starts under its domain's header").toBeGreaterThanOrEqual(block.header.bottom - EDGE_TOLERANCE_PX);
        expect(cell.right - cell.left).toBeGreaterThanOrEqual(floor.width - EDGE_TOLERANCE_PX);
        expect(cell.bottom - cell.top).toBeGreaterThanOrEqual(floor.height - EDGE_TOLERANCE_PX);
      }
    }
  });

  test("fits a phone-width window with no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openProjectPage(page);
    const g = await treemapGeometry(page);
    for (const block of g.blocks) expect(block.right).toBeLessThanOrEqual(g.treemap.right + EDGE_TOLERANCE_PX);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
  });
});
