import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { keepMapProbe, openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForMapStill, waitFrames } from "../../settle";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

const VIEW_SEGMENT = '[data-testid="topology-view-3d"]';

/** Starts a replay where it lives, in Settings › Map. */
async function startReplay(page: Page): Promise<void> {
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await page.getByTestId("app-settings-nav-map").click();
  await page.getByTestId("app-settings-replay-growth").click();
}

const namedDomains = (page: Page) =>
  page.evaluate(() => (window.__atlasMap!.dial!() as DialProbe).texts.filter((t) => t.role === "domain").map((t) => t.id).sort());

// The order the names come back in, every way a replay ends, and the pointer and wheel under one are
// judged on every frame in `src/widgets/ontology-map/ui/flat-motion/growth-replay.test.tsx`. This
// journey proves the page: its Settings row, the View segment's state, and the Escape key.
test("a replay clears the map and Escape brings it back, each time it is started", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__atlasMap?.dial?.()?.owns === true, undefined, { timeout: 90_000 });
  await waitForMapStill(page);
  const tile = page.locator(VIEW_SEGMENT);
  const domains = await namedDomains(page);
  expect(domains.length).toBeGreaterThan(1);

  for (const what of ["the first Escape", "the second Escape"]) {
    await expect(tile, "no replay runs at rest").toHaveAttribute("data-growth-replaying", "false");
    await startReplay(page);
    await expect(tile, "the View segment says a replay runs").toHaveAttribute("data-growth-replaying", "true");
    await expect.poll(() => namedDomains(page), { message: "the replay clears the domains' names" }).toEqual([]);
    await page.keyboard.press("Escape");
    // At once, long before the replay would have ended by itself.
    await waitFrames(page, 5);
    expect(await tile.getAttribute("data-growth-replaying"), `${what} rests the View segment`).toBe("false");
    await expect.poll(() => namedDomains(page), { message: `every domain is named again after ${what}` }).toEqual(domains);
  }
});

for (const from of ["another screen", "the Hex view"] as const) {
  test(`Settings replays from ${from}: it closes, shows Flat and plays`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 860 });
    await keepMapProbe(page);
    await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
    await openMapOnApp(page, "/en/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__atlasMap?.dial?.()?.owns === true, undefined, { timeout: 90_000 });
    await waitForMapStill(page);
    if (from === "another screen") {
      await page.getByTestId("app-nav-rail-item-changes").click();
      // Review draws a small map of its own beside the text, so a canvas says nothing here.
      await expect(page.locator(VIEW_SEGMENT), "the map has left").toHaveCount(0);
    } else {
      await page.locator(VIEW_SEGMENT).click();
      await page.getByTestId("topology-view-3d-choice-hex").click();
      await expect(page.locator('[data-map-view="hex"]')).toBeVisible();
    }

    await page.locator('[data-testid="app-settings-trigger"]:visible').click();
    await page.getByTestId("app-settings-nav-map").click();
    await page.getByTestId("app-settings-replay-growth").click();

    await expect(page.locator(VIEW_SEGMENT)).toHaveAttribute("data-growth-replaying", "true", { timeout: 15_000 });
    await expect(page.locator('[data-map-view="flat"]')).toBeVisible();
    await expect(page.getByTestId("app-settings-popover")).toBeHidden();
    await expect.poll(() => namedDomains(page), { message: "the replay clears the domains' names" }).toEqual([]);
    await page.keyboard.press("Escape");
    await expect.poll(() => namedDomains(page), { message: "every domain is named again" }).not.toEqual([]);
  });
}
