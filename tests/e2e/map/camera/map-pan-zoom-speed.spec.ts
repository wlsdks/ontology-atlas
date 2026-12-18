import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForMapSettled } from "../../settle";
import {
  coastOnlySlows,
  conceptsRideTheCamera,
  everyValueFinite,
  followsHand,
  holdsStill,
  noJumpAtRelease,
  settlesWithin,
  stepsWithinInput,
  stillWithoutInput,
} from "../../gesture-kit/frame-invariants";
import { openGestureInput } from "../../gesture-kit/gesture-input";
import { FRAME_MS, takeMapStage, type GestureRecording, type GestureStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, FLICK, MOUSE_60, PRESS_HOLD_RELEASE, TRACKPAD_120, wheelTrace, type HandProfile } from "../../gesture-kit/gesture-trace";
import { panGains, wheelGains } from "../../gesture-kit/hand-gains";
import { readAtlasMapPose, readHexBoardPose, type MapPose } from "../../gesture-kit/map-pose";
import { findGround } from "../../gesture-kit/press-points";
import { checkRandomPaths } from "../../gesture-kit/random-paths";
import { changeOver, partsReachTheWhole, returnsToStart, stepCountsAgree } from "../../gesture-kit/run-relations";

const DRAG_PX = 200;
const CANVAS = '[data-testid="ontology-map-canvas"]';
const HEX_CANVAS = '[data-testid="hex-board-map"] canvas';

/** A coast of 180 ms time constant falls from the fastest throw to rest in 7 to 8 of them, about 85 frames. */
const COAST_FRAMES = 100;

/** Reduced motion has no coast: the map is at rest in the frame after the hand lets go. */
const NO_COAST_FRAMES = 1;

/** A wheel notch eases in over ln(1000) time constants of 40 ms, 277 ms. */
const ZOOM_EASE_FRAMES = 18;

/** The board publishes its offset in whole pixels, so one frame's figure can be off by one. */
const HEX_ROUNDING = { x: 1, y: 1 } as const;

async function seedSpeeds(page: Page, speeds: { drag?: string; zoom?: string }) {
  await page.addInitScript((stored: { drag?: string; zoom?: string }) => {
    if (stored.drag) window.localStorage.setItem("atlas.appearance.map-drag-speed", stored.drag);
    if (stored.zoom) window.localStorage.setItem("atlas.appearance.map-zoom-speed", stored.zoom);
  }, speeds);
}

async function openFlatMap(page: Page, reducedMotion: "reduce" | "no-preference" = "reduce") {
  await page.clock.install();
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await page.emulateMedia({ reducedMotion });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await waitForMapSettled(page);
}

/** The running clock of `openFlatMap`'s page is the stage's from here. */
async function openHexBoard(page: Page): Promise<GestureStage> {
  await page.goto("/ko/topology/?view=hex&e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
  return takeMapStage(page, readHexBoardPose);
}

/** Bare board near its middle: no tile under the press. */
async function emptyBoardPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate((selector) => {
    const canvas = document.querySelector<HTMLCanvasElement>(selector)!;
    const box = canvas.getBoundingClientRect();
    const marks = [...document.querySelectorAll<HTMLElement>("[data-hex-id][data-mark]")].map((el) => el.dataset.mark!.split(",").map(Number));
    for (let fy = 0.3; fy <= 0.75; fy += 0.025) {
      for (let fx = 0.15; fx <= 0.6; fx += 0.02) {
        const x = box.x + box.width * fx;
        const y = box.y + box.height * fy;
        if (document.elementFromPoint(x, y) !== canvas) continue;
        if (marks.every(([markX, markY, radius]) => Math.hypot(box.x + markX! - x, box.y + markY! - y) > radius! * 1.2)) return { x, y };
      }
    }
    return null;
  }, HEX_CANVAS);
  expect(point, "no empty stretch of board to start a pan on").not.toBeNull();
  return point!;
}

/** Every frame of a background pan of the Flat map at one drag speed. */
function panProblems(pan: GestureRecording, speed: number, coastFrames: number): string[] {
  return [
    ...everyValueFinite(pan),
    ...followsHand(pan, panGains(speed)),
    ...stepsWithinInput(pan, panGains(speed)),
    ...stillWithoutInput(pan),
    ...holdsStill(pan, ["scale", "yaw", "pitch"]),
    ...conceptsRideTheCamera(pan),
    ...noJumpAtRelease(pan, panGains(speed)),
    ...coastOnlySlows(pan, panGains(speed)),
    ...settlesWithin(pan, coastFrames),
  ];
}

/** What the map said the hand held while the button was down and the drag had begun. */
const heldThings = (pan: GestureRecording) =>
  [...new Set(pan.frames.filter((frame) => frame.input.held).map((frame) => frame.pose.holds))].filter((holds) => holds !== "idle");

test("at 2x drag speed a 200 px background drag moves the flat map 400 px, two for one on every frame", async ({ page }) => {
  await seedSpeeds(page, { drag: "2" });
  await openFlatMap(page);
  const stage = await takeMapStage(page, readAtlasMapPose);
  const pull = async (x: number, profile: HandProfile) => stage.play(dragTrace(await findGround(stage, CANVAS), [{ x, y: 0 }], profile));
  // Half the way back first, so the 400 px stay inside the edge the map springs back from.
  await pull(-DRAG_PX / 2, PRESS_HOLD_RELEASE);
  for (const [name, profile] of Object.entries({ TRACKPAD_120, MOUSE_60, FLICK, PRESS_HOLD_RELEASE })) {
    const pan = await pull(DRAG_PX, profile);
    expect(heldThings(pan), "the press landed on a node, so this moved a node, not the map").toEqual(["pan"]);
    expect(panProblems(pan, 2, NO_COAST_FRAMES), name).toEqual([]);
    expect(changeOver(pan, "x"), name).toBeCloseTo(-DRAG_PX * 2, 0);
    expect(changeOver(pan, "y"), name).toBeCloseTo(0, 0);
    const back = await pull(-DRAG_PX, profile);
    expect(returnsToStart([pan, back], ["x", "y"]), name).toEqual([]);
  }
});

test("a thrown flat map coasts on the way it was going, only slows, and rests", async ({ page }) => {
  await openFlatMap(page, "no-preference");
  const stage = await takeMapStage(page, readAtlasMapPose);
  const from = await findGround(stage, CANVAS);
  const thrown = await stage.play(dragTrace(from, [{ x: 90, y: 40 }], FLICK, 12));
  expect(panProblems(thrown, 1, COAST_FRAMES)).toEqual([]);
  expect(Math.abs(changeOver(thrown, "x")), "the throw carried the map past the hand").toBeGreaterThan(120);
  const held = await stage.play(dragTrace(await findGround(stage, CANVAS), [{ x: -90, y: -40 }], PRESS_HOLD_RELEASE, 12));
  expect(panProblems(held, 1, NO_COAST_FRAMES), "a hand that rests before letting go throws nothing").toEqual([]);
  expect(changeOver(held, "x")).toBeCloseTo(90, 0);
});

test("a flat pan splits, repeats in any number of steps and survives random paths", async ({ page }) => {
  test.setTimeout(120_000);
  await openFlatMap(page);
  const stage = await takeMapStage(page, readAtlasMapPose);
  // The ground moves with each drag, so every press looks for bare map again.
  const drag = async (x: number, y: number, steps?: number) =>
    stage.play(dragTrace(await findGround(stage, CANVAS), [{ x, y }], TRACKPAD_120, steps));
  const whole = await drag(120, 60);
  await drag(-120, -60);
  expect(partsReachTheWhole(whole, [await drag(60, 30), await drag(60, 30)], ["x", "y"])).toEqual([]);
  await drag(-120, -60);
  const bySteps = new Map<number, GestureRecording>();
  for (const steps of [4, 8, 32]) {
    bySteps.set(steps, await drag(120, 60, steps));
    await drag(-120, -60);
  }
  expect(stepCountsAgree(bySteps, ["x", "y"])).toEqual([]);
  await checkRandomPaths({
    name: "Flat pan",
    seed: 20261218,
    reachPx: 200,
    problemsOf: async (offsets) => {
      const out = await stage.play(dragTrace(await findGround(stage, CANVAS), offsets, TRACKPAD_120, 8));
      const last = offsets.at(-1)!;
      await drag(-last.x, -last.y, 8);
      return panProblems(out, 1, NO_COAST_FRAMES);
    },
  });
});

test("a flat pan past the edge springs back to the limits the probe gives", async ({ page }) => {
  await openFlatMap(page);
  const stage = await takeMapStage(page, readAtlasMapPose);
  const limits = await page.evaluate(() => window.__atlasMap!.panLimits!()!);
  const start = await page.evaluate(() => window.__atlasMap!.camera()!);
  const pastEdgePx = (start.x - limits.minX) * start.scale + DRAG_PX / 2;
  const pulls = Math.ceil(pastEdgePx / 400);
  let last: GestureRecording | null = null;
  for (let pull = 0; pull < pulls; pull += 1) {
    last = await stage.play(dragTrace(await findGround(stage, CANVAS), [{ x: pastEdgePx / pulls, y: 0 }], PRESS_HOLD_RELEASE));
  }
  const farthest = Math.min(...last!.frames.map(({ pose }) => pose.x));
  expect(farthest, "the hand pulled the map past its edge").toBeLessThan(limits.minX);
  const rest = last!.frames.at(-1)!.pose;
  expect(Math.abs(rest.x - limits.minX) * rest.scale, "and the map came back to it, within a pixel").toBeLessThan(1);
});

test("the hex probe gives each frame's offset and tiles in fractions of a pixel, and what the hand holds", async ({ page }) => {
  await seedSpeeds(page, { drag: "0.5" });
  await openFlatMap(page);
  await openHexBoard(page);
  const from = await emptyBoardPoint(page);
  const input = await openGestureInput(page);
  const drawnFrame = async () => {
    await page.clock.runFor(FRAME_MS);
    return page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')!;
      return { ...window.__atlasHexBoard!.frame()!, published: (JSON.parse(canvas.dataset.frame!) as { offset: [number, number] }).offset };
    });
  };
  await input.send({ atMs: 0, kind: "move", ...from });
  const before = await drawnFrame();
  expect(before.held).toBe("idle");
  await input.send({ atMs: 8, kind: "press", ...from });
  await input.send({ atMs: 16, kind: "move", x: from.x + 20.5, y: from.y });
  const during = await drawnFrame();
  expect(during.held).toBe("pan");
  expect(during.offset[0] - before.offset[0], "half of 20.5 px").toBeCloseTo(10.25, 5);
  expect(during.offset.map(Math.round), "the whole pixels the board publishes are this offset rounded").toEqual(during.published);
  expect(Object.keys(during.tiles).length).toBeGreaterThan(0);
  for (const [id, [x, y]] of Object.entries(during.tiles)) {
    expect(x - before.tiles[id]![0], id).toBeCloseTo(10.25, 5);
    expect(y - before.tiles[id]![1], id).toBeCloseTo(0, 5);
  }
  await input.send({ atMs: 24, kind: "release", x: from.x + 20.5, y: from.y });
  expect((await drawnFrame()).held).toBe("idle");
});

test("at 0.5x drag speed a 200 px drag moves the hex board 100 px, one for two on every frame", async ({ page }) => {
  await seedSpeeds(page, { drag: "0.5" });
  await openFlatMap(page);
  const stage = await openHexBoard(page);
  const from = await emptyBoardPoint(page);
  for (const [name, profile] of Object.entries({ TRACKPAD_120, MOUSE_60, FLICK })) {
    const pan = await stage.play(dragTrace(from, [{ x: DRAG_PX, y: 0 }], profile));
    expect(
      [
        ...everyValueFinite(pan),
        ...followsHand(pan, panGains(0.5), { tolerance: HEX_ROUNDING }),
        ...stillWithoutInput(pan),
        ...holdsStill(pan, ["y", "scale"]),
        ...noJumpAtRelease(pan, panGains(0.5), HEX_ROUNDING),
        ...settlesWithin(pan, NO_COAST_FRAMES),
      ],
      name,
    ).toEqual([]);
    expect(Math.abs(changeOver(pan, "x") + DRAG_PX * 0.5), name).toBeLessThanOrEqual(1);
    await stage.play(dragTrace(from, [{ x: -DRAG_PX, y: 0 }], profile));
  }
});

test("wheel ticks ease the flat map's zoom to where they add up, one way and about the cursor", async ({ page }) => {
  await openFlatMap(page, "no-preference");
  const stage = await takeMapStage(page, readAtlasMapPose);
  const at = await findGround(stage, CANVAS);
  const ticks = [-40, -40, -40, -40];
  const zoom = await stage.play(wheelTrace(at, ticks));
  expect([
    ...everyValueFinite(zoom),
    ...stepsWithinInput(zoom, wheelGains(), { spreadFrames: ZOOM_EASE_FRAMES }),
    ...stillWithoutInput(zoom, { easeFrames: ZOOM_EASE_FRAMES }),
    ...zoomsOneWayAbout(zoom, await onCanvas(page, CANVAS, at)),
    ...settlesWithin(zoom, ZOOM_EASE_FRAMES),
  ]).toEqual([]);
  const asked = ticks.reduce((sum, tick) => sum + tick, 0) * wheelGains().scale!.perPx;
  expect(changeOver(zoom, "scale")).toBeCloseTo(asked, 3);
});

/** A point of the page in the pixels the pose is measured in, from the middle of the canvas. */
async function onCanvas(page: Page, selector: string, at: { x: number; y: number }) {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: at.x - box.x - box.width / 2, y: at.y - box.y - box.height / 2 };
}

/** Zooming in never zooms out on the way, and the ground under `anchor` stays under it on every frame. */
function zoomsOneWayAbout({ frames }: GestureRecording, anchor: { x: number; y: number }, tolerancePx = 0.5): string[] {
  const under = (pose: MapPose) => ({ x: anchor.x / pose.scale + pose.x, y: anchor.y / pose.scale + pose.y });
  const start = under(frames[0]!.pose);
  return frames.flatMap(({ pose }, index) => {
    const now = under(pose);
    const slipPx = Math.hypot(now.x - start.x, now.y - start.y) * pose.scale;
    const shrank = index > 0 && pose.scale < frames[index - 1]!.pose.scale * (1 - 1e-6);
    return [
      ...(slipPx > tolerancePx ? [`frame ${index}: the ground slipped ${slipPx.toFixed(2)} px from under the anchor`] : []),
      ...(shrank ? [`frame ${index}: the zoom went back`] : []),
    ];
  });
}

async function pinchWithGestures(page: Page, selector: string, at: { x: number; y: number;
}, scale: number) {
  return page.evaluate(
    ({ selector, at, scale }) => {
      const target = document.querySelector(selector)!;
      const events = [
        ["gesturestart", 1],
        ["gesturechange", Math.sqrt(scale)],
        ["gesturechange", scale],
        ["gestureend", scale]
        ].map(([type, value]) =>
        Object.assign(new Event(type as string, { bubbles: true, cancelable: true }), { scale: value, clientX: at.x, clientY: at.y }));
      for (const event of events) target.dispatchEvent(event);
      return events.every((event) => event.defaultPrevented);
    },
    { selector, at, scale });
}

test("a WebKit gesture pinch zooms the flat map and the hex board about the fingers on every frame", async ({ page }) => {
  await openFlatMap(page);
  const flat = await takeMapStage(page, readAtlasMapPose);
  const at = await findGround(flat, CANVAS);
  let handled = false;
  const pinch = await flat.record(async () => {
    handled = await pinchWithGestures(page, CANVAS, at, 1.5);
  });
  expect(handled).toBe(true);
  expect([...everyValueFinite(pinch), ...zoomsOneWayAbout(pinch, await onCanvas(page, CANVAS, at)), ...settlesWithin(pinch, NO_COAST_FRAMES)]).toEqual([]);
  expect(Math.exp(changeOver(pinch, "scale"))).toBeCloseTo(1.5, 3);

  await page.clock.resume();
  const hex = await openHexBoard(page);
  const board = page.getByTestId("hex-board-map");
  const readTile = () =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')!.getBoundingClientRect();
      const tile = document.querySelector<HTMLElement>('[data-testid="hex-board-map"] [data-hex-kind="project"][data-mark]')!;
      const [x, y, r] = tile.dataset.mark!.split(",").map(Number);
      return { x: canvas.x + x!, y: canvas.y + y!, r: r! };
    });
  const tile = await readTile();
  const hexPinch = await hex.record(async () => {
    handled = await pinchWithGestures(page, HEX_CANVAS, tile, 1.5);
  });
  expect(handled).toBe(true);
  const hexBox = (await page.locator(HEX_CANVAS).boundingBox())!;
  // The board's pose is measured from the canvas corner, and its whole-pixel offset may be one off at each end.
  const corner = { x: tile.x - hexBox.x, y: tile.y - hexBox.y };
  expect([...everyValueFinite(hexPinch), ...zoomsOneWayAbout(hexPinch, corner, 2), ...settlesWithin(hexPinch, NO_COAST_FRAMES)]).toEqual([]);
  expect(Math.exp(changeOver(hexPinch, "scale"))).toBeCloseTo(1.5, 3);

  await page.clock.resume();
  await expect(board).toHaveAttribute("data-hex-ready", "true");
  const zoomed = await readTile();
  expect(zoomed.r / tile.r).toBeCloseTo(1.5, 1);
  expect(Math.abs(zoomed.x - tile.x), "the mirror rounds marks to whole pixels").toBeLessThanOrEqual(1);
  expect(Math.abs(zoomed.y - tile.y), "the mirror rounds marks to whole pixels").toBeLessThanOrEqual(1);

  // A legend settling after the pinch moves the footer's top but not the rest, as it did on a slow runner.
  const footerTop = await board.getAttribute("data-hex-footer-top");
  expect(footerTop, "the board has read its footer").not.toBeNull();
  await page.getByTestId("hex-board-footer").evaluate((footer) => {
    footer.style.height = `${footer.getBoundingClientRect().height - 4}px`;
  });
  await page.waitForFunction(
    (before) => {
      const wrap = document.querySelector<HTMLElement>('[data-testid="hex-board-map"]')!;
      if (wrap.dataset.hexFooterTop === before) return false;
      // Counted in drawn frames: two after the board read the footer, a camera move it caused has painted.
      const host = window as unknown as { framesSinceFooter?: number };
      host.framesSinceFooter = (host.framesSinceFooter ?? 0) + 1;
      return host.framesSinceFooter > 2 && wrap.dataset.hexReady === "true";
    },
    footerTop,
    { polling: "raf" });
  expect((await readTile()).r, "a footer that leaves the rest in place keeps the reader's zoom").toBe(zoomed.r);
});

test("choosing speeds in Settings changes how far a drag and a zoom key move the map", async ({ page }) => {
  await openFlatMap(page);
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await page.getByTestId("app-settings-nav-map").click();
  await page.getByTestId("app-settings-map-drag-speed-0.5").click();
  await page.getByTestId("app-settings-map-zoom-speed-2").click();
  await expect(page.getByTestId("app-settings-map-drag-speed-0.5")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("app-settings-map-zoom-speed-2")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("app-settings-popover")).toHaveCount(0);
  expect(
    await page.evaluate(() => [
      window.localStorage.getItem("atlas.appearance.map-drag-speed"),
      window.localStorage.getItem("atlas.appearance.map-zoom-speed"),
    ]),
  ).toEqual(["0.5", "2"]);

  await page.locator(CANVAS).focus();
  await waitForMapSettled(page);
  const stage = await takeMapStage(page, readAtlasMapPose);
  const zoom = await stage.record(() => page.keyboard.press("="));
  expect([...everyValueFinite(zoom), ...zoomsOneWayAbout(zoom, { x: 0, y: 0 }), ...settlesWithin(zoom, COAST_FRAMES)]).toEqual([]);
  expect(Math.exp(changeOver(zoom, "scale"))).toBeCloseTo(1.25 ** 2, 3);

  const from = await findGround(stage, CANVAS);
  const pan = await stage.play(dragTrace(from, [{ x: DRAG_PX, y: 0 }], TRACKPAD_120));
  expect(heldThings(pan)).toEqual(["pan"]);
  expect(panProblems(pan, 0.5, NO_COAST_FRAMES)).toEqual([]);
  expect(changeOver(pan, "x")).toBeCloseTo(-DRAG_PX * 0.5, 0);
});
