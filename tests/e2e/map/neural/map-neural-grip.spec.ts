import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import type { NeuralGrip } from "../../atlas-map-probe";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForDomeEntered } from "../../settle";
import {
  coastOnlySlows,
  conceptsRideTheCamera,
  everyValueFinite,
  followsHand,
  holdsStill,
  noJumpAtBoundary,
  noJumpAtRelease,
  settlesWithin,
  stepsWithinInput,
  stillWithoutInput,
} from "../../gesture-kit/frame-invariants";
import { LONG_FRAME_MS, steadiestPlay } from "../../gesture-kit/frame-timing";
import { takeMapStage, type GestureRecording, type GestureStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, FLICK, MOUSE_60, PRESS_HOLD_RELEASE, TRACKPAD_120, type HandProfile } from "../../gesture-kit/gesture-trace";
import { panGains, turnGains } from "../../gesture-kit/hand-gains";
import { readAtlasMapPose } from "../../gesture-kit/map-pose";
import { findRim, findZone, zoneAt } from "../../gesture-kit/press-points";
import { checkRandomPaths } from "../../gesture-kit/random-paths";
import { changeOver, partsReachTheWhole, returnsToStart, stepCountsAgree } from "../../gesture-kit/run-relations";

/**
 * Over the dome a drag turns it; on the black ground outside a drag pans the map. Turning and
 * panning look alike on screen, so both axes are read from the probe on every drawn frame.
 */

const CANVAS = '[data-testid="ontology-map-canvas"]';

/** `ORBIT_SPREAD_MAX_FRAMES`: the dome spreads one report over at most four frames. */
const TURN_SPREAD_FRAMES = 4;

/** A coast of 180 ms time constant falls from the fastest throw to rest in 7 to 8 of them, about 85 frames. */
const COAST_FRAMES = 100;

const NEURAL_TURN = { yaw: turnGains().yaw } as const;

async function openNeural(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await page.addInitScript(() => {
    // Neural is opt-in and its choice lives in localStorage (`map-view-preferences`).
    window.localStorage.setItem("atlas.appearance.view3d", "on");
    window.localStorage.setItem("atlas.appearance.map-arrangement", "coupling");
  });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await waitForDomeEntered(page);
}

async function neuralStage(page: Page): Promise<GestureStage> {
  await page.clock.install();
  await openNeural(page);
  return takeMapStage(page, readAtlasMapPose);
}

/** One short pan outside the dome: the camera leaves its fit, so a turn no longer carries the zoom with it. */
async function leaveTheFit(stage: GestureStage): Promise<void> {
  const ground = await findZone(stage, CANVAS, "move");
  const pan = await stage.play(dragTrace(ground, [{ x: -60, y: 40 }], PRESS_HOLD_RELEASE));
  expect(followsHand(pan, panGains()), "the pan that leaves the fit").toEqual([]);
}

function turnProblems(turn: GestureRecording): string[] {
  return [
    ...everyValueFinite(turn),
    ...followsHand(turn, NEURAL_TURN, { spreadFrames: TURN_SPREAD_FRAMES }),
    ...stepsWithinInput(turn, turnGains(), { spreadFrames: TURN_SPREAD_FRAMES }),
    ...stillWithoutInput(turn, { easeFrames: TURN_SPREAD_FRAMES }),
    ...holdsStill(turn, ["x", "y", "scale"]),
    ...noJumpAtRelease(turn, NEURAL_TURN),
    ...coastOnlySlows(turn, NEURAL_TURN),
    ...settlesWithin(turn, COAST_FRAMES),
  ];
}

function panProblems(pan: GestureRecording): string[] {
  return [
    ...everyValueFinite(pan),
    ...followsHand(pan, panGains()),
    ...stepsWithinInput(pan, panGains()),
    ...stillWithoutInput(pan),
    ...holdsStill(pan, ["scale", "yaw", "pitch"]),
    ...conceptsRideTheCamera(pan),
    ...noJumpAtRelease(pan, panGains()),
    ...coastOnlySlows(pan, panGains()),
    ...settlesWithin(pan, COAST_FRAMES),
  ];
}

test("Neural: dragging outside the dome pans the map with the hand on every frame and never turns it", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  for (const [name, profile] of Object.entries({ TRACKPAD_120, MOUSE_60, FLICK, PRESS_HOLD_RELEASE })) {
    const pan = await stage.play(dragTrace(await findZone(stage, CANVAS, "move"), [{ x: 112, y: 72 }], profile));
    expect(panProblems(pan), name).toEqual([]);
    expect(Math.hypot(changeOver(pan, "x"), changeOver(pan, "y")), `${name}: the map went at least as far as the hand`).toBeGreaterThan(130);
    const back = await stage.play(dragTrace(await findZone(stage, CANVAS, "move"), [{ x: -112, y: -72 }], profile));
    expect(panProblems(back), `${name} back`).toEqual([]);
  }
});

test("Neural: dragging over the dome turns it with the hand on every frame and never moves the map", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  await leaveTheFit(stage);
  for (const [name, profile] of Object.entries({ TRACKPAD_120, MOUSE_60, FLICK, PRESS_HOLD_RELEASE })) {
    const grip = await findZone(stage, CANVAS, "grab");
    const turn = await stage.play(dragTrace(grip, [{ x: 112, y: 0 }], profile));
    expect(turnProblems(turn), name).toEqual([]);
    expect(changeOver(turn, "yaw"), `${name}: 112 px is at least 0.8 rad`).toBeGreaterThan(0.8);
  }
});

test("Neural: a turn from the untouched fit holds the zoom still while it turns, after release and into the next drag", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  // No pan first: the camera still stands on the fit the map opened with.
  const turn = async (x: number, profile: HandProfile) => stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x, y: 0 }], profile));
  const turns = [await turn(150, TRACKPAD_120), await turn(150, PRESS_HOLD_RELEASE), await turn(-220, FLICK)];
  for (const [index, each] of turns.entries()) expect(turnProblems(each), `turn ${index + 1}`).toEqual([]);
  expect(changeOver(turns[0]!, "yaw"), "150 px is at least 1 rad").toBeGreaterThan(1);
  const joined = { ...turns.at(-1)!, frames: turns.flatMap((each) => each.frames) };
  expect(holdsStill(joined, ["x", "y", "scale"]), "from the fit to the end of the last turn").toEqual([]);
});

test("Neural: a drag keeps what it grabbed when the pointer crosses the dome's edge", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  await leaveTheFit(stage);
  const rim = await findRim(stage, CANVAS, 20);
  // Four margins, so the pointer ends as far past the edge as it began before it and then some.
  const outward = { x: (rim.outside.x - rim.inside.x) * 2, y: (rim.outside.y - rim.inside.y) * 2 };
  const turn = await stage.play(dragTrace(rim.inside, [outward], PRESS_HOLD_RELEASE));
  expect([...turnProblems(turn), ...noJumpAtBoundary(turn, NEURAL_TURN, rim.isInside)], "from the dome outwards").toEqual([]);
  await stage.play(dragTrace(rim.inside, [{ x: -outward.x, y: -outward.y }], PRESS_HOLD_RELEASE));
  const pan = await stage.play(dragTrace(rim.outside, [{ x: -outward.x, y: -outward.y }], PRESS_HOLD_RELEASE));
  expect([...panProblems(pan), ...noJumpAtBoundary(pan, panGains(), rim.isInside)], "from the ground inwards").toEqual([]);
});

test("Neural: a turn undoes, splits and repeats in any number of steps to the same pose", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  await leaveTheFit(stage);
  // A turn carries cells under any fixed point, so every press looks for bare dome again.
  const drag = async (x: number, steps?: number) => stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x, y: 0 }], PRESS_HOLD_RELEASE, steps));

  const whole = await drag(160);
  const reverse = await drag(-160);
  expect(returnsToStart([whole, reverse], ["yaw", "pitch"])).toEqual([]);
  const parts = [await drag(80), await drag(80)];
  expect(partsReachTheWhole(whole, parts, ["yaw", "pitch"])).toEqual([]);
  await drag(-160);
  const bySteps = new Map<number, GestureRecording>();
  for (const steps of [4, 8, 32]) {
    bySteps.set(steps, await drag(160, steps));
    await drag(-160);
  }
  expect(stepCountsAgree(bySteps, ["yaw", "pitch"])).toEqual([]);
});

test("Neural: no random path over the dome makes it jump, drift or keep turning", async ({ page }) => {
  test.setTimeout(180_000);
  const stage = await neuralStage(page);
  await leaveTheFit(stage);
  await checkRandomPaths({
    name: "Neural turn",
    seed: 20261218,
    reachPx: 160,
    problemsOf: async (offsets) => turnProblems(await stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), offsets, TRACKPAD_120, 10))),
  });
});

test("Neural: turning the dome at a hand's real speed draws no frame longer than 50 ms", async ({ page }) => {
  test.setTimeout(120_000);
  await openNeural(page);
  const box = (await page.locator(CANVAS).boundingBox())!;
  const timing = await steadiestPlay(
    page,
    "Neural turn",
    dragTrace({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, [{ x: 200, y: 0 }, { x: 0, y: 0 }], TRACKPAD_120, 60),
  );
  expect(timing.longestMs, "every play of the gesture held a frame on screen for longer than 50 ms").toBeLessThanOrEqual(LONG_FRAME_MS);
});

test("Neural: the cursor names two zones (grab over the dome, move outside)", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  // A rule with no cursor is discoverable only by dragging, the drag-only discovery this repository forbids.
  const overTheDome = await findZone(stage, CANVAS, "grab");
  const onTheGround = await findZone(stage, CANVAS, "move");
  expect(await zoneAt(stage, CANVAS, overTheDome), "over the dome the cursor offers to grab").toBe("grab");
  expect(await zoneAt(stage, CANVAS, onTheGround), "outside the dome the cursor offers to move").toBe("move");
});

test("Neural: the probe gives the grip's edge where the cursor changes, and the limits the camera rests in", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  const rim = await findRim(stage, CANVAS, 2);
  const box = (await page.locator(CANVAS).boundingBox())!;
  const { grip, camera, limits } = await page.evaluate(() => {
    const probe = window.__atlasMap as NonNullable<Window["__atlasMap"]> & { dome: () => { grip: NeuralGrip } };
    return { grip: probe.dome().grip, camera: probe.camera()!, limits: probe.panLimits!()! };
  });
  const reach = (at: { x: number; y: number }) => Math.hypot((at.x - box.x - grip.x) / grip.halfWidth, (at.y - box.y - grip.y) / grip.halfHeight);
  expect(reach(rim.inside), "2 px inside the edge the cursor names").toBeLessThan(1);
  expect(reach(rim.outside), "2 px outside it").toBeGreaterThan(1);
  expect(camera.x).toBeGreaterThan(limits.minX);
  expect(camera.x).toBeLessThan(limits.maxX);
  expect(camera.y).toBeGreaterThan(limits.minY);
  expect(camera.y).toBeLessThan(limits.maxY);
});
