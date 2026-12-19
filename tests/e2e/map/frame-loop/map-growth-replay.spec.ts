import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForMapStill, waitFrames } from "../../settle";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

const VIEW_SEGMENT = '[data-testid="topology-view-3d"]';

/** Presses the View menu's replay row, which starts a replay or stops the running one. */
async function pressReplay(page: Page): Promise<void> {
  await page.locator(VIEW_SEGMENT).click();
  await page.locator('[data-testid="topology-replay-growth"]').click();
}

const namedDomains = (page: Page) =>
  page.evaluate(() => (window.__atlasMap!.dial!() as DialProbe).texts.filter((t) => t.role === "domain").map((t) => t.id).sort());

// The order the names come back in, every way a replay ends, and the pointer and wheel under one are
// judged on every frame in `src/widgets/ontology-map/ui/flat-motion/growth-replay.test.tsx`. This
// journey proves the page: its menu row, the View segment's state, and the Escape key.
test("the View menu's replay row clears the map and brings it back on a second press and on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__atlasMap?.dial?.()?.owns === true, undefined, { timeout: 90_000 });
  await waitForMapStill(page);
  const tile = page.locator(VIEW_SEGMENT);
  const domains = await namedDomains(page);
  expect(domains.length).toBeGreaterThan(1);

  for (const [what, stop] of [["a second press", () => pressReplay(page)], ["Escape", () => page.keyboard.press("Escape")]] as const) {
    await expect(tile, "no replay runs at rest").toHaveAttribute("data-growth-replaying", "false");
    await pressReplay(page);
    await expect(tile, "the View segment says a replay runs").toHaveAttribute("data-growth-replaying", "true");
    await expect.poll(() => namedDomains(page), { message: "the replay clears the domains' names" }).toEqual([]);
    await stop();
    // At once, long before the replay would have ended by itself.
    await waitFrames(page, 5);
    expect(await tile.getAttribute("data-growth-replaying"), `${what} rests the View segment`).toBe("false");
    await expect.poll(() => namedDomains(page), { message: `every domain is named again after ${what}` }).toEqual(domains);
  }
});
