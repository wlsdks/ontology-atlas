import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The document does not scroll; the shell owns the viewport. Any document scroll range means an
 * element leaked outside the viewport, so exactly that is measured across states, including
 * expanded ones.
 */

const WIDTHS = [
  { w: 1040, h: 720 },
  { w: 1440, h: 900 },
] as const;

const ROUTES = ["/ko/?guides=off", "/ko/topology/?guides=off", "/ko/docs/?guides=off"] as const;

async function documentScrollSlack(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollHeight - el.clientHeight;
  });
}

test.describe("document scroll lock: the shell owns the viewport", () => {
  // One opened folder walks every route at both windows, each pair its own step.
  test("document scroll range is 0 on every route at the smallest and a wide window", async ({ page }) => {
    await installDesktopRailRuntime(page);
    await page.setViewportSize({ width: WIDTHS[0].w, height: WIDTHS[0].h });
    await mountDesktopVault(page, "ko");
    for (const { w, h } of WIDTHS) {
      for (const route of ROUTES) {
        await test.step(`${route} @ ${w}×${h}`, async () => {
          await page.setViewportSize({ width: w, height: h });
          await page.goto(route, { waitUntil: "domcontentloaded" });
          if (route === "/ko/docs/?guides=off") {
            await expect(page.locator('[data-testid="map-documents-panel"] [data-docs-viewer]')).toBeVisible();
          }
          // During the gateway's Suspense swap there are briefly two <main> elements — first() just confirms readiness.
          await expect(page.locator("main").first()).toBeVisible({ timeout: 20_000 });
          // Hydration can shift the layout — poll for the settled value.
          await expect
            .poll(() => documentScrollSlack(page), { timeout: 10_000, message: `${route} @ ${w}×${h}: document scroll range is 0` })
            .toBeLessThanOrEqual(0);
        });
      }
    }
  });
});
