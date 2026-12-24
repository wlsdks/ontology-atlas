import { expect, test, type Page } from "@playwright/test";

import { atlasSampleFiles, installDesktopRailRuntime, storefrontFiles } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";

/**
 * Leaving the Hex board by the menu or Back and returning shows the same place, zoom and names. Only a
 * browser has what broke it: the map's entrance scales the board while its panels are not up yet, so a
 * size or room read then is not the board's.
 */

const CANVAS = '[data-testid="hex-board-map"] canvas';

/** What the board drew last, once it has drawn the same for ten frames. */
async function drawnAtRest(page: Page) {
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
  return page.evaluate(async (selector) => {
    const read = () => {
      const { R, offset, names } = JSON.parse(document.querySelector<HTMLCanvasElement>(selector)?.dataset.frame ?? "{}") as { R: number; offset: [number, number]; names: number };
      return { R, x: Math.round(offset?.[0]), y: Math.round(offset?.[1]), names };
    };
    let last = JSON.stringify(read());
    for (let still = 0; still < 30; still += 1) {
      await new Promise(requestAnimationFrame);
      const now = JSON.stringify(read());
      if (now !== last || document.getAnimations().some((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime as number))) still = 0;
      last = now;
    }
    return JSON.parse(last) as ReturnType<typeof read>;
  }, CANVAS);
}

const railLink = (page: Page, name: "리뷰" | "지도") => page.getByTestId("app-nav-rail").getByRole("link", { name, exact: true });

async function comeBackBothWays(page: Page, what: string) {
  const left = await drawnAtRest(page);
  expect(left.names, `${what}: the board names its concepts`).toBeGreaterThan(0);
  await railLink(page, "리뷰").click();
  await expect(page.getByTestId("hex-board-map")).toHaveCount(0);
  await railLink(page, "지도").click();
  expect(await drawnAtRest(page), `${what}, back by the menu`).toEqual(left);
  await railLink(page, "리뷰").click();
  await expect(page.getByTestId("hex-board-map")).toHaveCount(0);
  await page.goBack();
  expect(await drawnAtRest(page), `${what}, back by Back`).toEqual(left);
}

test("the Hex board stands as it was left, by the menu and by Back, at rest, with a concept chosen, and zoomed", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1200, height: 760 });
  await installDesktopRailRuntime(page, storefrontFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?view=hex&guides=off&e2e=1");
  await comeBackBothWays(page, "at rest");

  await page.getByTestId("topology-index-row").nth(1).click();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await comeBackBothWays(page, "with a concept chosen");

  const box = (await page.locator(CANVAS).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.6);
  await page.mouse.wheel(0, -300);
  await comeBackBothWays(page, "zoomed in on a chosen concept");
});

test("the Hex board first reached from another screen fits as one opened by its address does", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, atlasSampleFiles(), undefined, { replaceFixture: true });
  await page.addInitScript(() => window.localStorage.setItem("atlas.appearance.hex-board", "on"));
  await openMapOnApp(page, "/ko/topology/?view=hex&guides=off&e2e=1");
  const opened = await drawnAtRest(page);
  await page.goto("/ko/projects/?guides=off&e2e=1");
  await railLink(page, "지도").click();
  expect(await drawnAtRest(page)).toEqual(opened);
});
