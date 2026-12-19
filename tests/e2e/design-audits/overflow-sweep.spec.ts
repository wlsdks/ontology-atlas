import { waitForDocumentPaint } from '../visual-ready';
import { test, expect } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { visitInApp } from "../navigate-in-app";
import { isOverflowing, measureOverflow, mediaBandFloors } from "../page-fit";

// A screen is measured where its entrance ends, and an entrance moves no width.
test.use({ contextOptions: { reducedMotion: "reduce" } });

/** The app's window floor (`src-tauri/tauri.conf.json`); the sweep starts there and follows the stylesheets' bands up. */
const APP_FLOOR = { width: 1040, height: 720 };

const MAP_DOCUMENTS_ROUTE = "/en/docs/?guides=off";

/** The app's addresses. The website's own pages are the not-found screen here, so `site/website-page-fit.spec.ts` measures them. */
const ROUTES = [
  "/en/",
  "/en/projects/",
  "/en/project/fallback/?slug=ontology-atlas",
  "/en/project/new/",
  // Only the user-facing surfaces still alive after R10 (auth and cloud surfaces permanently removed).
  "/en/topology/",
  "/en/ontology/",
  "/en/architecture/?view=overview&guides=off",
  MAP_DOCUMENTS_ROUTE,
];

async function waitForOverflowSurface(
  page: import("@playwright/test").Page,
  url: string,
) {
  if (url !== MAP_DOCUMENTS_ROUTE) return;
  await expect(
    page.locator('[data-testid="map-documents-panel"] [data-docs-viewer]'),
  ).toBeVisible();
}

test("no route overflows sideways at the narrowest width of any band the stylesheets declare", async ({ page }) => {
  // A hang detector: about two seconds a route at each width.
  test.setTimeout(600_000);
  await installDesktopRailRuntime(page);
  await page.setViewportSize(APP_FLOOR);
  await mountDesktopVault(page);
  const widths = await mediaBandFloors(page, APP_FLOOR.width);
  console.log(`[OVF] widths: ${widths.join(", ")}`);
  expect(widths.length, "the stylesheets declare width bands; none read means the reader broke").toBeGreaterThan(3);
  for (const width of widths) {
    await test.step(`${width} wide`, async () => {
      await page.setViewportSize({ width, height: Math.max(APP_FLOOR.height, Math.round((width * 9) / 16)) });
      const violations: Array<{ route: string; scroll: number; bodyScroll: number; client: number }> = [];
      for (const url of ROUTES) {
        await visitInApp(page, url);
        await waitForDocumentPaint(page);
        await waitForOverflowSurface(page, url);
        const measured = await measureOverflow(page);
        if (isOverflowing(measured)) violations.push({ route: url, ...measured });
      }
      expect.soft(violations, `overflow at ${width} wide: ${JSON.stringify(violations)}`).toHaveLength(0);
    });
  }
});

/**
 * Instrument probe: `html` and `body` set `overflow-x: hidden`, so `documentElement.scrollWidth`
 * does not grow and only `body.scrollWidth` reports overflow. Deleting the `bodyScroll` term
 * as redundant turns this red.
 */
test("instrument probe: catches an overflowing element for real, which documentElement alone cannot", async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.setViewportSize({ width: 1040, height: 720 });
  await mountDesktopVault(page, "ko");
  await page.goto("/ko/docs/?guides=off", { waitUntil: "domcontentloaded" });
  await waitForDocumentPaint(page);
  await expect(
    page.locator('[data-testid="map-documents-panel"] [data-docs-viewer]'),
  ).toBeVisible();

  const clean = await measureOverflow(page);
  expect(
    isOverflowing(clean),
    "if it overflows before planting, this probe proves nothing",
  ).toBe(false);

  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div data-testid="ovf-probe" style="width:1400px;height:8px"></div>',
    );
  });
  await waitForDocumentPaint(page);
  const dirty = await measureOverflow(page);

  /* **Calls the gate's own predicate** — asserting the measurement alone stays green when a term is deleted. */
  expect(
    isOverflowing(dirty),
    "the gate's verdict formula missed the planted 1400px, so this sweep's zero is not evidence",
  ).toBe(true);
  expect(
    dirty.scroll,
    "if documentElement.scrollWidth saw the overflow, the overflow-x:hidden premise changed; update this message then",
  ).toBeLessThanOrEqual(dirty.client);

  await page.evaluate(() => document.querySelector('[data-testid="ovf-probe"]')?.remove());
});

// Resize transition 1920<->2560: changes the viewport without a reload to check that no overflow
// appears at the moment `.topology-ui-scale`'s zoom media query recomputes. This is closest to
// resizing after an SPA route change (plugging or unplugging an external monitor, dragging the
// window). One opened folder serves every route.
test("no route overflows while the window crosses the 2400 zoom query and back", async ({ page }) => {
  test.setTimeout(600_000);
  await installDesktopRailRuntime(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mountDesktopVault(page);
  for (const url of ROUTES) {
    await test.step(url, async () => {
      const violations: Array<{ step: string; scroll: number; bodyScroll: number; client: number }> = [];
      await page.setViewportSize({ width: 1920, height: 1080 });
      await visitInApp(page, url);
      await waitForDocumentPaint(page);
      await waitForOverflowSurface(page, url);

      await page.setViewportSize({ width: 2560, height: 1440 });
      await waitForDocumentPaint(page);
      const afterGrow = await measureOverflow(page);
      if (isOverflowing(afterGrow)) violations.push({ step: "1920->2560", ...afterGrow });

      await page.setViewportSize({ width: 1920, height: 1080 });
      await waitForDocumentPaint(page);
      const afterShrink = await measureOverflow(page);
      if (isOverflowing(afterShrink)) violations.push({ step: "2560->1920", ...afterShrink });

      expect.soft(violations, `resize-transition overflow on ${url}: ${JSON.stringify(violations)}`).toHaveLength(0);
    });
  }
});
