import { expect, test, type Page } from "@playwright/test";

import { FLAT_LAYOUTS, holdDesktopReads, installDesktopRailRuntime, refuseDesktopLayouts, releaseDesktopReads, storefrontSampleFiles } from "../../desktop-rail-arrival-harness";
import { followsHand, holdsStill } from "../../gesture-kit/frame-invariants";
import { takeMapStage, type GestureRecording, type GestureStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, PRESS_HOLD_RELEASE } from "../../gesture-kit/gesture-trace";
import { panGains } from "../../gesture-kit/hand-gains";
import { MAP_AXES, readAtlasMapPose } from "../../gesture-kit/map-pose";
import { waitForMapSettled } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import { probe } from "./neural-dogfood";

/** The wait between pressing Neural and Rust's cloud, and the assembly that follows, read frame by frame. */

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/** Each wave of the assembly peaks at 55 to 60 px a frame; a concept put in place at once crosses hundreds. */
const ASSEMBLY_STEP_PX = 80;

const neuralDrawn = (page: Page) => probe(page, (map) => map.dome() !== null);

async function flatStage(page: Page): Promise<GestureStage> {
  await page.clock.install();
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await waitForMapSettled(page);
  return takeMapStage(page, readAtlasMapPose);
}

async function pressNeural({ page, record }: GestureStage): Promise<GestureRecording> {
  await record(() => page.getByTestId("topology-view-3d").click());
  return record(() => page.getByTestId("topology-view-3d-choice-neural").click());
}

/** The farthest any concept moved between two drawn frames, in px. */
function longestStep({ frames }: GestureRecording): number {
  return Math.max(...frames.slice(1).flatMap(({ pose }, index) =>
    Object.entries(pose.nodes).map(([id, [x, y]]) => {
      const before = frames[index]!.pose.nodes[id];
      return before === undefined ? 0 : Math.hypot(x - before[0], y - before[1]);
    })));
}

test("Neural: the flat map stands still and pans with the hand until the cloud is there, which then assembles without a jump", async ({ page }) => {
  const stage = await flatStage(page);
  await holdDesktopReads(page, [FLAT_LAYOUTS]);
  expect(holdsStill(await pressNeural(stage), MAP_AXES), "the flat map while it waits").toEqual([]);
  expect(await neuralDrawn(page)).toBe(false);
  const pan = await stage.play(dragTrace({ x: 1200, y: 780 }, [{ x: -80, y: -40 }], PRESS_HOLD_RELEASE));
  expect(followsHand(pan, panGains()), "a pan while it waits").toEqual([]);

  await releaseDesktopReads(page);
  const arriving = await stage.drawUntil("the cloud is drawn", () => neuralDrawn(page));
  const assembling = await stage.record(async () => {});
  expect(assembling.settledAfterFrames, "the cloud comes to rest").not.toBeNull();
  const steps = [longestStep(arriving), longestStep(assembling)];
  expect(Math.max(...steps)).toBeLessThan(ASSEMBLY_STEP_PX);
});

test("Neural: without a cloud the flat map stays and pans, and turning Neural off and on asks again", async ({ page }) => {
  const stage = await flatStage(page);
  await refuseDesktopLayouts(page, "cancelled");
  expect(holdsStill(await pressNeural(stage), MAP_AXES)).toEqual([]);
  expect(await neuralDrawn(page)).toBe(false);
  const pan = await stage.play(dragTrace({ x: 1200, y: 780 }, [{ x: -80, y: -40 }], PRESS_HOLD_RELEASE));
  expect(followsHand(pan, panGains())).toEqual([]);

  await refuseDesktopLayouts(page, null);
  await stage.record(() => page.getByTestId("topology-view-3d").click());
  await stage.record(() => page.getByTestId("topology-view-3d-choice-flat").click());
  await pressNeural(stage);
  await stage.drawUntil("the cloud is drawn", () => neuralDrawn(page));
});
