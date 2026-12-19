import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { visitInApp } from "../navigate-in-app";
import { measureOverflow, outsideWindow } from "../page-fit";
import { waitForPageSettled } from "../settle";

/**
 * Sweeps the app's live surfaces at 1512 and 1040x720 for: no horizontal document scroll (wide
 * content scrolls inside its own container), no interactive or text element leaving the viewport,
 * and no two `role="dialog"` open at once. One opened folder walks them, each pair its own soft step.
 * The website's pages are read by `site/website-page-fit.spec.ts`.
 */

test.use({ contextOptions: { reducedMotion: "reduce" } });

const WIDTHS = [
  { label: "14in", width: 1512, height: 900 },
  { label: "app-floor", width: 1040, height: 720 },
] as const;

const ROUTES = [
  "/ko/topology/",
  "/ko/docs/",
  /* English tab labels are longer than Korean ones, so one English route with a tab strip is swept too. */
  "/en/library/",
  "/ko/projects/",
] as const;

test("no live surface overflows, loses a control past the window's edge or opens two dialogs", async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.setViewportSize({ width: WIDTHS[0].width, height: WIDTHS[0].height });
  await mountDesktopVault(page, "ko");
  for (const { label, width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    for (const route of ROUTES) {
      await test.step(`${label} ${width}px: ${route}`, async () => {
        await visitInApp(page, route);
        if (route === "/ko/docs/") {
          await expect(page.locator('[data-testid="map-documents-panel"] [data-docs-viewer]')).toBeVisible();
        }
        await waitForPageSettled(page);

        const { bodyScroll, client } = await measureOverflow(page);
        expect.soft(bodyScroll, `${route} at ${width}: the document scrolls horizontally (${bodyScroll} > ${client})`).toBeLessThanOrEqual(client + 1);
        expect.soft(await outsideWindow(page), `${route} at ${width}: elements outside the viewport`).toEqual([]);
        // #62 — zero conflicting overlays open at once. The first-visit auto tour may have one.
        expect.soft(await page.locator('[role="dialog"]').count(), `${route} at ${width}: more than one dialog is open at once`).toBeLessThanOrEqual(1);
      });
    }
  }
});
