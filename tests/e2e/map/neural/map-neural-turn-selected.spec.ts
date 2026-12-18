import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForDomeEntered, waitForMapStill } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { neuralTurnProblems } from "../../gesture-kit/gesture-checks";
import { takeMapStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, PRESS_HOLD_RELEASE } from "../../gesture-kit/gesture-trace";
import { turnGains } from "../../gesture-kit/hand-gains";
import { readAtlasMapPose } from "../../gesture-kit/map-pose";
import { findZone } from "../../gesture-kit/press-points";
import { changeOver } from "../../gesture-kit/run-relations";
import { probe } from "./neural-dogfood";

/**
 * Selecting a concept on a turned cloud refits the cloud into the area the panel leaves free, and a
 * further 45 degree turn at that same zoom keeps every cell there.
 */

const CANVAS = '[data-testid="ontology-map-canvas"]';
const SUBJECT = "capability:order-placement";

/** Turns the cloud by `radians` from bare ground inside it, the hand at rest before it lets go, and gives the clock back. */
async function turnBy(page: Page, radians: number, name: string) {
  const stage = await takeMapStage(page, readAtlasMapPose);
  const grip = await findZone(stage, CANVAS, "grab");
  const turn = await stage.play(dragTrace(grip, [{ x: radians / turnGains().yaw!.perPx, y: 0 }], PRESS_HOLD_RELEASE));
  expect(neuralTurnProblems(turn), name).toEqual([]);
  expect(changeOver(turn, "yaw"), `${name}: the angle the hand asked for`).toBeCloseTo(radians, 2);
  await page.clock.resume();
  await page.mouse.move(2, 2);
  await waitForMapStill(page, { what: "dome" });
}

/** The cells whose centres lie outside the canvas area the toolbar and the detail panel leave free. */
async function cellsOutsideFreeArea(page: Page) {
  const canvas = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const toolbar = await page.getByTestId("topology-top-toolbar").boundingBox();
  const panel = await page.getByTestId("map-detail-panel").boundingBox();
  const free = {
    left: canvas.x,
    right: panel ? panel.x : canvas.x + canvas.width,
    top: toolbar ? toolbar.y + toolbar.height : canvas.y,
    bottom: canvas.y + canvas.height,
  };
  const cells = (await probe(page, (p) => p.nodes())).filter((n) => !n.hidden);
  return cells
    .map((n) => ({ id: n.id, x: canvas.x + n.x, y: canvas.y + n.y }))
    .filter((c) => c.x < free.left || c.x > free.right || c.y < free.top || c.y > free.bottom);
}

test("turning Neural after a selection keeps every cell in the free area, and the map comes to rest", async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install();
  await page.setViewportSize({ width: 1512, height: 945 });
  await page.addInitScript(() => {
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    window.localStorage.setItem("atlas.appearance.map-arrangement", "coupling");
  });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await waitForDomeEntered(page, 120_000);
  await expect.poll(() => probe(page, (p) => p.nodes().some((n) => n.id === "capability:order-placement")), { timeout: 60_000 }).toBe(true);

  await turnBy(page, Math.PI / 4, "the turn before the selection");
  const canvas = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const cell = (await probe(page, (p) => p.nodes())).find((n) => n.id === SUBJECT)!;
  await page.mouse.click(canvas.x + cell.x, canvas.y + cell.y);
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", SUBJECT);
  await page.mouse.move(2, 2);
  await waitForMapStill(page, { what: "camera" });

  await turnBy(page, Math.PI / 4, "the turn after it");
  await waitForMapStill(page, { what: "camera" });
  expect(await cellsOutsideFreeArea(page)).toEqual([]);
});
