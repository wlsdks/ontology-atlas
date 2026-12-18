import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import type { NeuralGrip } from "../../atlas-map-probe";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { syntheticVault } from "../../hex-board-vaults";
import { waitForDomeEntered, waitForMapStill } from "../../settle";
import { followsHand, holdsStill, noJumpAtBoundary } from "../../gesture-kit/frame-invariants";
import { LONG_FRAME_MS, steadiestPlay } from "../../gesture-kit/frame-timing";
import { neuralTurnProblems, panProblems } from "../../gesture-kit/gesture-checks";
import { joinRecordings, takeMapStage, type GestureRecording, type GestureStage } from "../../gesture-kit/gesture-stage";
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

const NEURAL_TURN = { yaw: turnGains().yaw } as const;

async function openNeural(page: Page, files = storefrontSampleFiles()): Promise<void> {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true });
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

/** One short pan outside the dome, so the camera stands where the hand put it and not on the fit. */
async function leaveTheFit(stage: GestureStage): Promise<void> {
  const ground = await findZone(stage, CANVAS, "move");
  const pan = await stage.play(dragTrace(ground, [{ x: -60, y: 40 }], PRESS_HOLD_RELEASE));
  expect(followsHand(pan, panGains()), "the pan that leaves the fit").toEqual([]);
}

/**
 * Neural with its rightmost concept picked by a click, which a turn carries across the whole map, its
 * panel open and the camera at rest, `zoomSteps` presses of `+` in from the fit.
 */
async function selectedStage(page: Page, zoomSteps = 0): Promise<GestureStage> {
  await page.clock.install();
  await openNeural(page, syntheticVault(30, 6));
  const cell = await page.evaluate((selector) => {
    const canvas = document.querySelector(selector)!;
    const box = canvas.getBoundingClientRect();
    const cells = window.__atlasMap!.nodes().filter((node) => !node.hidden && document.elementFromPoint(box.left + node.x, box.top + node.y) === canvas);
    const { id, x, y } = cells.reduce((right, node) => (node.x > right.x ? node : right));
    return { id, x: box.left + x, y: box.top + y };
  }, CANVAS);
  await page.mouse.click(cell.x, cell.y);
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", cell.id);
  await page.mouse.move(2, 2);
  await waitForMapStill(page, { what: "camera" });
  for (let step = 0; step < zoomSteps; step += 1) await page.keyboard.press("+");
  await waitForMapStill(page, { what: "camera" });
  return takeMapStage(page, readAtlasMapPose);
}

/** Seven turns one way, a little more than once round. */
async function turnOnceRound(stage: GestureStage): Promise<GestureRecording> {
  const turns: GestureRecording[] = [];
  for (let turn = 0; turn < 7; turn += 1) {
    turns.push(await stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x: 120, y: 0 }], PRESS_HOLD_RELEASE)));
  }
  const round = joinRecordings(turns);
  expect(Math.abs(changeOver(round, "yaw")), "seven turns go once round").toBeGreaterThan(2 * Math.PI);
  return round;
}

/** The concepts any drawn frame put off the canvas. */
async function conceptsOffCanvas(page: Page, { frames }: GestureRecording): Promise<string[]> {
  const { width, height } = (await page.locator(CANVAS).boundingBox())!;
  const off = new Set<string>();
  for (const { pose } of frames) {
    for (const [id, [x, y]] of Object.entries(pose.nodes)) if (!(x >= 0 && x <= width && y >= 0 && y <= height)) off.add(id);
  }
  return [...off];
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
    expect(neuralTurnProblems(turn), name).toEqual([]);
    expect(changeOver(turn, "yaw"), `${name}: 112 px is at least 0.8 rad`).toBeGreaterThan(0.8);
  }
});

test("Neural: a turn from the untouched fit holds the zoom still while it turns, after release and into the next drag", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  // No pan first: the camera still stands on the fit the map opened with.
  const turn = async (x: number, profile: HandProfile) => stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x, y: 0 }], profile));
  const turns = [await turn(150, TRACKPAD_120), await turn(150, PRESS_HOLD_RELEASE), await turn(-220, FLICK)];
  for (const [index, each] of turns.entries()) expect(neuralTurnProblems(each), `turn ${index + 1}`).toEqual([]);
  expect(changeOver(turns[0]!, "yaw"), "150 px is at least 1 rad").toBeGreaterThan(1);
  expect(holdsStill(joinRecordings(turns), ["x", "y", "scale"]), "from the fit to the end of the last turn").toEqual([]);
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test.describe(`with a concept selected, prefers-reduced-motion: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });

    test("Neural: turning once round leaves the map where the selection put it, every concept on the canvas", async ({ page }) => {
      test.setTimeout(120_000);
      const stage = await selectedStage(page);
      const round = await turnOnceRound(stage);
      expect(holdsStill(round, ["x", "y", "scale"])).toEqual([]);
      expect(await conceptsOffCanvas(page, round)).toEqual([]);
    });

    test("Neural: zoomed in and panned, letting go of the pan or of a turn never moves the map", async ({ page }) => {
      test.setTimeout(120_000);
      const stage = await selectedStage(page, 2);
      const pan = await stage.play(dragTrace(await findZone(stage, CANVAS, "move"), [{ x: -20, y: 10 }], PRESS_HOLD_RELEASE));
      expect(panProblems(pan), "the pan").toEqual([]);
      expect(holdsStill(await turnOnceRound(stage), ["x", "y", "scale"]), "the turns after it").toEqual([]);
    });
  });
}

test("Neural: a drag keeps what it grabbed when the pointer crosses the dome's edge", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  await leaveTheFit(stage);
  const rim = await findRim(stage, CANVAS, 20);
  // Four margins, so the pointer ends as far past the edge as it began before it and then some.
  const outward = { x: (rim.outside.x - rim.inside.x) * 2, y: (rim.outside.y - rim.inside.y) * 2 };
  const turn = await stage.play(dragTrace(rim.inside, [outward], PRESS_HOLD_RELEASE));
  expect([...neuralTurnProblems(turn), ...noJumpAtBoundary(turn, NEURAL_TURN, rim.isInside)], "from the dome outwards").toEqual([]);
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
    problemsOf: async (offsets) => neuralTurnProblems(await stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), offsets, TRACKPAD_120, 10))),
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
