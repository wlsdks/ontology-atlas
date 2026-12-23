import { expect, test, type Page } from "@playwright/test";

import { atlasSampleFiles, installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { navigateInApp } from "../../navigate-in-app";
import { openMapOnApp } from "../open-map-on-app";

/**
 * Leaving Neural by the menu or Back and returning shows the same place, zoom, chosen concept and
 * names. What broke it: the cloud was made anew on the way back, so its first frame took the camera
 * for one a hand had just let go of and pulled it to where the chosen concept starts assembling from.
 */

const ADDRESS = "/ko/topology/?view=neural&guides=off&e2e=1";

interface Drawn {
  camera: { x: number; y: number; scale: number };
  pose: { yaw: number; pitch: number };
  chosen: string | null;
  /** Where each concept is drawn and how large, in CSS px. */
  concepts: Record<string, [number, number, number]>;
  /** The names on the canvas, each with its place. */
  names: string[];
}

/** What Neural drew last, once its cloud is up and it has drawn the same for thirty frames with nothing animating. */
async function drawnAtRest(page: Page): Promise<Drawn> {
  await page.waitForFunction(() => {
    const map = (window as unknown as { __atlasMap?: { dome: () => { ramp: number; entryArmed: boolean; settling: boolean } | null } }).__atlasMap;
    const dome = map?.dome();
    return dome != null && dome.ramp >= 1 && !dome.entryArmed && !dome.settling;
  }, undefined, { polling: "raf", timeout: 60_000 });
  return page.evaluate(async () => {
    type Map = {
      camera: () => { x: number; y: number; scale: number };
      dome: () => { yaw: number; pitch: number };
      selection: () => { nodeId: string | null };
      nodes: () => { id: string; x: number; y: number; radius: number }[];
      labels: () => { text: string; minX: number; minY: number }[];
    };
    const map = (window as unknown as { __atlasMap: Map }).__atlasMap;
    const px = (value: number) => Math.round(value * 10) / 10;
    const read = () => {
      const { x, y, scale } = map.camera();
      const { yaw, pitch } = map.dome();
      return {
        camera: { x: px(x), y: px(y), scale: Number(scale.toFixed(4)) },
        pose: { yaw: Number(yaw.toFixed(4)), pitch: Number(pitch.toFixed(4)) },
        chosen: map.selection().nodeId,
        concepts: Object.fromEntries(map.nodes().map((n) => [n.id, [px(n.x), px(n.y), px(n.radius)]])),
        names: map.labels().map(({ text, minX, minY }) => `${text} ${Math.round(minX)},${Math.round(minY)}`).sort(),
      };
    };
    let last = JSON.stringify(read());
    for (let still = 0; still < 30; still += 1) {
      await new Promise(requestAnimationFrame);
      const now = JSON.stringify(read());
      if (now !== last || document.getAnimations().some((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime as number))) still = 0;
      last = now;
    }
    return JSON.parse(last) as ReturnType<typeof read>;
  }) as Promise<Drawn>;
}

async function zoom(page: Page) {
  const { camera } = await drawnAtRest(page);
  const box = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await drawnAtRest(page)).camera.scale, { message: "the wheel zooms in" }).toBeGreaterThan(camera.scale * 1.2);
}

const railLink = (page: Page, name: "도메인" | "지도") => page.getByTestId("app-nav-rail").getByRole("link", { name, exact: true });

async function goAway(page: Page) {
  await railLink(page, "도메인").click();
  await expect(page.getByTestId("ontology-map-canvas")).toHaveCount(0);
}

/** The map stands as it was left: its camera, turn, chosen concept and names, and every concept within half a pixel. */
function expectAsLeft(now: Drawn, left: Drawn, how: string) {
  const { concepts, ...rest } = now;
  const { concepts: were, ...leftRest } = left;
  expect(rest, how).toEqual(leftRest);
  expect(Object.keys(concepts), how).toEqual(Object.keys(were));
  const moved = Object.entries(were).filter(([id, was]) => was.some((value, at) => Math.abs(value - concepts[id]![at]!) > 0.5));
  expect(moved.map(([id]) => id), `${how}: concepts that moved or changed size`).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The menu's address carries no `e2e`, and the map answers questions only under it.
  await page.addInitScript(() => {
    const has = URLSearchParams.prototype.has;
    URLSearchParams.prototype.has = function (name, value) {
      return name === "e2e" || has.call(this, name, value);
    };
  });
  await installDesktopRailRuntime(page, atlasSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, ADDRESS);
});

const chooseADomain = async (page: Page) => {
  await page.getByTestId("topology-index-row").nth(1).click();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
};

for (const [how, leaveIt] of [
  ["at rest", async () => {}],
  ["with a concept chosen", chooseADomain],
  ["zoomed in on a chosen concept", async (page: Page) => { await chooseADomain(page); await zoom(page); }],
] as const) {
  test(`Neural stands as it was left, by the menu and by Back: ${how}`, async ({ page }) => {
    await leaveIt(page);
    const left = await drawnAtRest(page);
    expect(left.names.length, "Neural names its concepts").toBeGreaterThan(0);
    await goAway(page);
    await railLink(page, "지도").click();
    expectAsLeft(await drawnAtRest(page), left, "back by the menu");
    await goAway(page);
    await page.goBack();
    expectAsLeft(await drawnAtRest(page), left, "back by Back");
  });
}

test("arriving with another concept chosen fits the cloud for that concept, however the person left the last one", async ({ page }) => {
  test.setTimeout(90_000);
  await page.getByTestId("topology-index-row").nth(2).click();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  const other = (await drawnAtRest(page)).chosen;
  const address = new URL(page.url());
  const leaveTheFirst = async (zoomIn: boolean) => {
    await page.getByTestId("topology-index-row").nth(1).click();
    await expect.poll(async () => (await drawnAtRest(page)).chosen).not.toBe(other);
    if (zoomIn) await zoom(page);
    await goAway(page);
    await navigateInApp(page, `${address.pathname}${address.search}`);
  };
  // The fit reads the canvas while the map still arrives, so it must not depend on how far that is.
  // Among important rules the first layer wins, which puts this one before the reduced-motion rule.
  const entrancesTake = (duration: string) => page.addStyleTag({ content: `@layer theme { * { animation-duration: ${duration} !important; } }` });
  await entrancesTake("0s");
  await leaveTheFirst(false);
  const arrived = await drawnAtRest(page);
  expect(arrived.chosen).toBe(other);
  await entrancesTake("600ms");
  await leaveTheFirst(true);
  expectAsLeft(await drawnAtRest(page), arrived, "the concept's own view");
});
