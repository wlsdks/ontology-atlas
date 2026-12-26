import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import "../../atlas-map-probe";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { syntheticVault } from "../../hex-board-vaults";
import { waitForDomeEntered, waitForMapStill } from "../../settle";
import { followsHand, holdsStill } from "../../gesture-kit/frame-invariants";
import { LONG_FRAME_MS, steadiestPlay } from "../../gesture-kit/frame-timing";
import { neuralTurnProblems, panProblems } from "../../gesture-kit/gesture-checks";
import { joinRecordings, takeMapStage, type GestureRecording, type GestureStage } from "../../gesture-kit/gesture-stage";
import { dragTrace, MOUSE_60, PRESS_HOLD_RELEASE, TRACKPAD_120 } from "../../gesture-kit/gesture-trace";
import { panGains } from "../../gesture-kit/hand-gains";
import { MAP_AXES, readAtlasMapPose } from "../../gesture-kit/map-pose";
import { findZone } from "../../gesture-kit/press-points";
import { changeOver } from "../../gesture-kit/run-relations";
import { MAP_CHAT_DOOR, openMapWidth } from "../../map-chat-door";

/**
 * Over the dome a drag turns it; on the black ground outside a drag pans the map. Turning and
 * panning look alike on screen, so both axes are read from the probe on every drawn frame.
 */

const CANVAS = '[data-testid="ontology-map-canvas"]';

/** A cloud so small that the corner of its box can stand on the canvas with no concept in it. */
const THREE_DOMAINS_OF_SIX: Record<string, string> = Object.fromEntries([
  ["shop.md", "---\nslug: shop\nkind: project\ntitle: Shop\ndomains: [domains/d0, domains/d1, domains/d2]\n---\n"],
  ...[0, 1, 2].flatMap((d) => [
    [`domains/d${d}.md`, `---\nslug: domains/d${d}\nkind: domain\ntitle: Area ${d}\ncapabilities: [${[0, 1, 2, 3, 4, 5].map((c) => `capabilities/d${d}c${c}`).join(", ")}]\n---\n`],
    ...[0, 1, 2, 3, 4, 5].map((c) => {
      const needs = c > 0 ? `capabilities/d${d}c${Math.floor(c / 2)}` : d > 0 ? `capabilities/d${d - 1}c0` : "";
      return [`capabilities/d${d}c${c}.md`, `---\nslug: capabilities/d${d}c${c}\nkind: capability\ntitle: Area ${d} step ${c}\ndomain: domains/d${d}\ndependencies: [${needs}]\n---\n`];
    }),
  ]),
]);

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
  return selectConcept(page, { zoomSteps });
}

async function selectConcept(page: Page, { zoomSteps = 0, id: wanted }: { zoomSteps?: number; id?: string } = {}): Promise<GestureStage> {
  const cell = await page.evaluate(({ selector, wanted }) => {
    const canvas = document.querySelector(selector)!;
    const box = canvas.getBoundingClientRect();
    const cells = window.__atlasMap!.nodes().filter((node) => !node.hidden && (wanted === undefined || node.id === wanted) && document.elementFromPoint(box.left + node.x, box.top + node.y) === canvas);
    const { id, x, y } = cells.reduce((right, node) => (node.x > right.x ? node : right));
    return { id, x: box.left + x, y: box.top + y };
  }, { selector: CANVAS, wanted });
  await page.mouse.click(cell.x, cell.y);
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", cell.id);
  await page.mouse.move(2, 2);
  await waitForMapStill(page, { what: "camera" });
  for (let step = 0; step < zoomSteps; step += 1) await page.keyboard.press("+");
  await waitForMapStill(page, { what: "camera" });
  return takeMapStage(page, readAtlasMapPose);
}

async function turnBy(stage: GestureStage, px: number): Promise<void> {
  const turn = await stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x: px, y: 0 }], PRESS_HOLD_RELEASE));
  expect(Math.abs(changeOver(turn, "yaw")), "the cloud turned").toBeGreaterThan(px / 240);
}

/** Escape with the concept still selected, until the panel has left the page and the map rests. */
async function closePanel(stage: GestureStage): Promise<GestureRecording> {
  const panel = stage.page.getByTestId("map-detail-panel");
  const pressed = await stage.record(() => stage.page.keyboard.press("Escape"));
  const leaving = await stage.drawUntil("the panel leaves the page", async () => (await panel.count()) === 0);
  return joinRecordings([pressed, leaving, await stage.record(async () => {})]);
}

/** From the map before the window changed size, through the first frame at the new one, until it rests. */
async function resizeWindow(stage: GestureStage, size: { width: number; height: number }): Promise<GestureRecording> {
  await stage.page.setViewportSize(size);
  const resized = await stage.drawUntil("the canvas takes the window's new size", () =>
    stage.page.locator(CANVAS).evaluate((canvas: HTMLCanvasElement) => canvas.width === Math.round(canvas.clientWidth * devicePixelRatio) && canvas.height === Math.round(canvas.clientHeight * devicePixelRatio)));
  return joinRecordings([resized, await stage.record(async () => {})]);
}

/** The frames drawn at the window's new size: it moves every concept on the screen, under a still camera too. */
function drawnAtTheNewSize(recording: GestureRecording): GestureRecording {
  const before = recording.frames[0]!.pose.nodes;
  const first = recording.frames.findIndex(({ pose }) => Object.entries(pose.nodes).some(([id, [x, y]]) => Math.hypot(x - before[id]![0], y - before[id]![1]) > 1));
  expect(first, "a frame was drawn at the new size").toBeGreaterThan(0);
  return { ...recording, frames: recording.frames.slice(first) };
}

// Every hand's drag on either zone, its coast, its reverse, its parts and random paths, the edge between
// the zones, and a selection under full and reduced motion are judged on every frame in
// `src/widgets/ontology-map/ui/neural-motion/grip.test.tsx`. This journey proves the page: a real mouse
// reads the two zones by their cursor, and each press does what its cursor said.
test("Neural: a mouse turns the dome where the cursor offers to grab and pans the map where it offers to move", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await neuralStage(page);
  await leaveTheFit(stage);
  const turn = await stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x: 112, y: 0 }], MOUSE_60));
  expect(neuralTurnProblems(turn)).toEqual([]);
  expect(changeOver(turn, "yaw"), "112 px is at least 0.8 rad").toBeGreaterThan(0.8);
  expect(panProblems(await stage.play(dragTrace(await findZone(stage, CANVAS, "move"), [{ x: 112, y: 72 }], TRACKPAD_120)))).toEqual([]);
});

// Every other size change, at the fit, at a pan's limit and under reduced motion, is judged in
// `src/widgets/ontology-map/ui/neural-motion/window.test.tsx`; here the page's own panel and chat do it.
test("Neural: zoomed in, turned and the panel closed, the agent chat keeps the map in the middle of its room and turns or sizes nothing", async ({ page }) => {
  test.setTimeout(120_000);
  const stage = await selectedStage(page, 2);
  await stage.play(dragTrace(await findZone(stage, CANVAS, "grab"), [{ x: 360, y: 0 }], PRESS_HOLD_RELEASE));
  await closePanel(stage);
  const before = await openMapWidth(page);
  await page.getByTestId(MAP_CHAT_DOOR).click();
  const opening = await stage.drawUntil("the chat narrows the map", async () => (await openMapWidth(page)) < before - 300);
  const opened = joinRecordings([opening, await stage.record(async () => {})]);
  expect(holdsStill(opened, MAP_AXES.filter((axis) => axis !== "x")), "the chat opened").toEqual([]);
  const first = opened.frames[0]!.pose, last = opened.frames.at(-1)!.pose;
  expect(Math.abs((last.x - first.x) * last.scale - (before - await openMapWidth(page)) / 2), "the map keeps the middle of the room it has").toBeLessThan(2);
});

test("Neural: turned with a concept selected, a slow drag of the window's edge keeps the concept clear of its panel on every frame and frames the map anew once", async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install();
  await openNeural(page, THREE_DOMAINS_OF_SIX);
  // These turns bring it close to the panel and still clear of it.
  const concept = "capability:d1c2";
  const stage = await selectConcept(page, { id: concept });
  for (const px of [120, 120, 120, 78]) await turnBy(stage, px);
  const narrower = Array.from({ length: 12 }, (_, step) => 1504 - step * 16);
  const reframed: string[] = [];
  for (const [pass, widths] of Object.entries({ narrower, wider: narrower.toReversed(), again: narrower })) {
    for (const width of widths) {
      if (width === stage.page.viewportSize()!.width) continue;
      const step = drawnAtTheNewSize(await resizeWindow(stage, { width, height: 900 }));
      const [canvas, panel] = await Promise.all([page.locator(CANVAS).boundingBox(), page.getByTestId("map-detail-panel").boundingBox()]);
      const at = `${pass}, ${width} px wide`;
      expect(Math.max(...step.frames.map(({ pose }) => pose.nodes[concept]![0])), at).toBeLessThan(panel!.x - canvas!.x);
      const moves = step.frames.slice(1).map(({ pose }, i) => (pose.x - step.frames[i]!.pose.x) * pose.scale);
      const net = Math.abs(moves.reduce((sum, move) => sum + move, 0));
      expect(moves.reduce((sum, move) => sum + Math.abs(move), 0) - net, `${at}: the map moves one way`).toBeLessThan(1);
      if (net > 20) reframed.push(at);
    }
  }
  expect(reframed, "widths at which the map slid further than the edge did").toHaveLength(1);
  expect(reframed[0]).toContain("narrower");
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
