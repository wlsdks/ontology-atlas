import { expect, test } from "@playwright/test";

// The `window.__atlasMap` type is declared in one place.
import "./atlas-map-probe";
import { waitForMapStill } from "./settle";

/** A page with no app: a stand-in for the map's probe, moving on the page's own frames. */
const STAND_IN = "http://settle.localhost/";
const MOVING_FRAMES = 12;
const STEP_PX = 5;

test("a map wait counts the frames the page's clock draws, not the browser's polls", async ({ page }) => {
  await page.clock.install();
  await page.route(STAND_IN, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>
        let x = 0;
        let drawn = 0;
        window.__atlasMap = {
          camera: () => ({ x, y: 0, scale: 1, width: 100, height: 100 }),
          nodes: () => [{ id: "a", x, y: 0, hidden: false }],
        };
        const frame = () => {
          drawn += 1;
          if (drawn <= ${MOVING_FRAMES}) x += ${STEP_PX};
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      </script>`,
    }),
  );
  await page.goto(STAND_IN);
  // The page's clock stops with the stand-in mid-motion, as a page clock that falls behind holds the map.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));

  let resolved = false;
  const settled = waitForMapStill(page).then(() => {
    resolved = true;
  });
  // Thirty of the browser's frames go by while the page's clock draws none.
  await page.waitForFunction(() => {
    const w = window as Window & { __polls?: number };
    w.__polls = (w.__polls ?? 0) + 1;
    return w.__polls >= 30;
  }, undefined, { polling: "raf" });
  expect(resolved, "the wait called the map still while the page's clock held it mid-motion").toBe(false);

  await page.clock.resume();
  await settled;
  expect(await page.evaluate(() => window.__atlasMap!.camera()!.x), "the wait returned only once the motion had ended").toBe(MOVING_FRAMES * STEP_PX);
});
