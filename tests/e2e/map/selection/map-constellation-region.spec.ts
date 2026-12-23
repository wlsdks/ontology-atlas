import { expect, test } from "@playwright/test";
import koMessages from '../../../../messages/ko.json' with { type: 'json' };
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForMapStill } from "../../settle";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * The saved concept sets open from the View menu as a named region beside the map, never a
 * dialog: nothing about it is modal.
 */
test("The concept sets row in the View menu opens a named region, not a dialog", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await waitForMapStill(page, { what: "camera" });

  const view = page.getByTestId("topology-view-3d");
  const region = page.getByRole("region", { name: koMessages.constellations.listTitle });
  expect(await region.count(), "the region already exists before opening").toBe(0);

  await view.click();
  await page.getByTestId("saved-constellations-open").click();
  await expect(region).toBeVisible();
  const id = await region.getAttribute("id");
  expect(id, "the region has no id, so nothing can point at it").toBeTruthy();
  // It never claims to be a dialog, because nothing about it is modal.
  expect(await page.getByRole("dialog").count(), "claims to be a dialog although it is not modal").toBe(0);

  // The View menu hangs from the same segment: opening it takes the list away, never under it.
  await view.click();
  await expect(region).toHaveCount(0);
  await page.getByTestId("saved-constellations-open").click();
  await expect(region).toBeVisible();

  // Focus returns to the View segment it hangs from, and Escape closes.
  await expect(view).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(region).toHaveCount(0);
  await expect(view).toBeFocused();
});
