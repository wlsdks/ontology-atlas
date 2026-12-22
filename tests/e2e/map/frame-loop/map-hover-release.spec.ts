import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import "../../atlas-map-probe";
import { waitForMapSettled } from "../../settle";

// That a map the pointer has left makes no call on its canvas, from every domain, is judged in
// `src/widgets/ontology-map/ui/flat-motion/idle.test.tsx`. This journey proves the page: a real mouse
// that leaves for the rail beside the canvas reaches the map, and its idle gate sleeps on the page's clock.
test("the map stops drawing frames once the cursor leaves the canvas for the rail", async ({ page }) => {
  await page.clock.install();
  await installDesktopRailRuntime(page);
  await openMapOnApp(page, "/ko/topology?synth=800&guides=off&e2e=1");
  await waitForMapSettled(page);
  const box = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const target = (await page.evaluate(() =>
    window.__atlasMap!.nodes().find((n) => !n.hidden && n.x > 140 && n.y > 140 && n.x < innerWidth - 140 && n.y < innerHeight - 140)))!;
  const hovered = () => page.evaluate(() => window.__atlasMap!.hover());
  /** When the idle gate last recorded an awake frame, in the page's own clock. */
  const lastAwake = () => page.evaluate(() => window.__atlasMap!.idleDebug().lastActive?.t ?? 0);

  await page.mouse.move(box.x + target.x, box.y + target.y);
  await expect.poll(hovered).toBe(target.id);

  // The canvas covers the whole screen, so only the rail gives a `pointerleave` and no move over bare canvas.
  const rail = (await page.getByTestId("app-nav-rail-item-workStatus").boundingBox())!;
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2);
  await expect.poll(hovered, { message: "the cursor left to the rail but the hover was not released" }).toBeNull();
  let previous = -1;
  await expect.poll(async () => {
    const now = await lastAwake();
    const still = now === previous;
    previous = now;
    return still;
  }, { message: "the idle gate keeps recording awake frames after the cursor left" }).toBe(true);
  // One second of the page's clock, in which a sleeping gate records no awake frame.
  await page.clock.runFor(1_000);
  expect(await lastAwake(), "the sleeping map woke again within one second").toBe(previous);
});
