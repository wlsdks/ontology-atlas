import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForMapStill } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";

test.use({ viewport: { width: 1512, height: 900 }, contextOptions: { reducedMotion: "no-preference" } });

/** The panel's words and height on every frame from Escape until it is gone. */
test("the concept panel leaves as it stood", async ({ page }) => {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true, writable: true });
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off&p=capability:checkout");
  const panel = page.getByTestId("map-detail-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("map-detail-panel-edit-menu-trigger")).toBeVisible();
  await waitForMapStill(page);

  const frames = await page.evaluate(async () => {
    const seen: { words: string; height: number }[] = [];
    const look = () => document.querySelector<HTMLElement>('[data-testid="map-detail-panel"]');
    const note = (at: HTMLElement) => seen.push({ words: at.textContent ?? "", height: at.offsetHeight });
    note(look()!);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    for (;;) {
      await new Promise((next) => requestAnimationFrame(next));
      const at = look();
      if (!at) return seen;
      note(at);
    }
  });
  // The first look is before Escape; how many frames the exit takes is the machine's speed.
  expect(frames.length, "the panel left without an exit to look at").toBeGreaterThan(1);
  expect([...new Set(frames.map((frame) => JSON.stringify(frame)))]).toHaveLength(1);
});
