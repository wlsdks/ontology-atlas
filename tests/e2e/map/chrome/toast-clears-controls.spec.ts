import { expect, test, type Page } from "@playwright/test";

import { TEXT_SIZE_ROOT_PERCENT, type TextSize } from "../../../../src/shared/lib/preferences/text-size";
import { installDesktopRailRuntime, listDesktopFiles } from "../../desktop-rail-arrival-harness";
import { setTextSize, SMALLEST_WINDOW } from "../../page-fit";
import { waitForBoxStill, waitFrames } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";

/**
 * A passing notice never lies over a control: a create leaves its notice standing for ten seconds, and
 * each surface a person opens in that time keeps every button (`toast-clearance.ts`).
 */

const TOAST = '[data-sonner-toast][data-front="true"]';

/** Every control the notice lies over, read from the boxes: the control is what stands right under it. */
async function coveredByNotice(page: Page): Promise<string[]> {
  // The notice takes its place on the frame after the surface arrives, then glides there.
  await waitFrames(page, 4);
  await waitForBoxStill(page.locator(TOAST));
  await expect(page.locator(TOAST), "the notice still stands, or this reads nothing").toBeVisible();
  return page.evaluate((toast) => {
    const notice = document.querySelector(toast)!.getBoundingClientRect();
    const covered: string[] = [];
    for (const control of document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, [role="tab"], [role="option"]')) {
      if (control.closest("[data-sonner-toaster], [inert], [aria-hidden='true']")) continue;
      const box = control.getBoundingClientRect();
      const [left, right] = [Math.max(box.left, notice.left), Math.min(box.right, notice.right)];
      const [top, bottom] = [Math.max(box.top, notice.top), Math.min(box.bottom, notice.bottom)];
      if (right - left < 1 || bottom - top < 1) continue;
      const under = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).find((element) => !element.closest("[data-sonner-toaster]"));
      if (under && control.contains(under)) covered.push(control.dataset.testid ?? control.textContent!.trim().slice(0, 40));
    }
    return covered;
  }, TOAST);
}

/** Adds a concept from the map's create card, whose notice then stands. */
async function addConcept(page: Page, title: string) {
  await page.getByTestId("ontology-map-canvas").focus();
  await page.keyboard.press("n");
  await page.getByTestId("create-node-title").fill(title);
  await page.getByTestId("create-node-title").press("Enter");
  await expect.poll(async () => ((await listDesktopFiles(page)) ?? []).some((path) => path.endsWith(`${title.toLowerCase().replaceAll(" ", "-")}.md`))).toBe(true);
  await expect(page.locator(TOAST)).toBeVisible();
}

for (const [locale, size] of [["ko", "default"], ["ko", "larger"], ["en", "larger"]] as const satisfies readonly (readonly [string, TextSize])[]) {
  test(`a standing notice covers no control of a panel, a form or a dialog, ${locale} at ${TEXT_SIZE_ROOT_PERCENT[size]}% text`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(SMALLEST_WINDOW);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setTextSize(page, size);
    await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true, writable: true });
    await openMapOnApp(page, `/${locale}/topology/?guides=off&e2e=1`);
    await expect.poll(() => page.evaluate(() => window.__atlasMap?.nodes().length ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);

    await addConcept(page, "Returned parcel inspection");
    await expect(page.getByTestId("map-detail-panel")).toBeVisible();
    expect(await coveredByNotice(page), "over the concept panel").toEqual([]);

    // With nothing chosen the concept list stands open, so the notice's room starts at its right edge.
    await page.getByTestId("map-detail-panel-close").click();
    await expect(page.getByTestId("topology-index-panel")).toBeVisible();
    await page.getByTestId("ontology-map-canvas").focus();
    await page.keyboard.press("n");
    await expect(page.getByTestId("create-node-form")).toBeVisible();
    await page.getByTestId("create-node-title").fill("Refund approval by a manager");
    expect(await coveredByNotice(page), "over the create card").toEqual([]);
    await page.getByTestId("create-node-submit").click();
    await expect.poll(async () => ((await listDesktopFiles(page)) ?? []).some((path) => path.endsWith("refund-approval-by-a-manager.md")), "the create button takes the press").toBe(true);

    await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-title", "Refund approval by a manager");
    await page.getByTestId("map-detail-panel-edit-menu-trigger").click();
    await page.getByTestId("map-detail-panel-action-edit").click();
    await expect(page.getByTestId("meaning-editor-panel")).toBeVisible();
    expect(await coveredByNotice(page), "over the relation form").toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("meaning-editor-panel")).toBeHidden();

    await addConcept(page, "Settlement reconciliation");
    await page.getByTestId("map-detail-panel-open-full-detail").click();
    await expect(page.getByTestId("full-detail")).toBeVisible();
    expect(await coveredByNotice(page), "over the full-detail dialog").toEqual([]);
  });
}
