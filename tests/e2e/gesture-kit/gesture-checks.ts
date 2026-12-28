/** Every rule one kind of gesture must keep, gathered so that each spec asks for all of them. */

import type { Page } from "@playwright/test";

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
} from "./frame-invariants";
import type { GestureRecording } from "./gesture-stage";
import type { Point } from "./gesture-trace";
import { panGains, tiltGains, turnGains, wheelGains } from "./hand-gains";
import { axisChange, type MapPose } from "./map-pose";

/** A coast of 180 ms time constant falls from the fastest throw to rest in 7 to 8 of them, about 85 frames. */
const COAST_FRAMES = 100;

/** A wheel notch eases in over ln(1000) time constants of 40 ms, 277 ms. */
const ZOOM_EASE_FRAMES = 18;

/** Where nothing coasts, as on Hex, the map is at rest in the frame after the hand lets go. */
const NO_COAST_FRAMES = 1;

/** `ORBIT_SPREAD_MAX_FRAMES`: Neural spreads one report over at most four frames. */
const TURN_SPREAD_FRAMES = 4;

/** From the press's first effect to the release, the hand holds one thing. */
function holdsOnly({ frames }: GestureRecording, wanted: MapPose["holds"], name: string): string[] {
  const held = frames.filter((frame) => frame.input.held && frame.pose.holds !== "idle").map((frame) => frame.pose.holds);
  return held.length > 0 && held.every((holds) => holds === wanted) ? [] : [`the hand held ${[...new Set(held)].join(", ") || "nothing"}, not ${name}`];
}

/** A pan of any map whose pose is measured in drawn pixels. */
export function panProblems(pan: GestureRecording, { speed = 1, coastFrames = COAST_FRAMES } = {}): string[] {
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

/** A pan on bare Flat map at 1:1. */
export const flatPanProblems = (pan: GestureRecording): string[] => [...holdsOnly(pan, "pan", "the map"), ...panProblems(pan)];

/** A pan of the Hex board at 1:1, flat or tilted: the ground stays under the hand as it is drawn. */
export function hexPanProblems(pan: GestureRecording): string[] {
  const asDrawn = pan.frames.map((frame) => ({ ...frame, pose: { ...frame.pose, y: frame.pose.y * Math.cos(frame.pose.pitch) } }));
  return [...holdsOnly(pan, "pan", "the board"), ...panProblems({ ...pan, frames: asDrawn }, { coastFrames: NO_COAST_FRAMES })];
}

/** A Shift-drag that tilts the Hex board, up to the release; `rest` is the pitch it then takes at once under reduced motion. */
export function hexTiltProblems(tilt: GestureRecording, rest: number): string[] {
  const end = tilt.frames.at(-1)!.pose.pitch;
  return [
    ...holdsOnly(tilt, "tilt", "the board's tilt"),
    ...everyValueFinite(tilt),
    ...followsHand(tilt, tiltGains()),
    ...stepsWithinInput(tilt, tiltGains()),
    ...stillWithoutInput(tilt),
    ...holdsStill(tilt, ["x", "y", "scale"]),
    ...settlesWithin(tilt, NO_COAST_FRAMES),
    ...(end === rest ? [] : [`the board came to rest at ${end}, not at ${rest}`]),
  ];
}

/** A turn of Neural by its dome. `pitch` meets a wall, so only `yaw` must follow the hand exactly. */
export function neuralTurnProblems(turn: GestureRecording): string[] {
  const yaw = { yaw: turnGains().yaw };
  return [
    ...everyValueFinite(turn),
    ...followsHand(turn, yaw, { spreadFrames: TURN_SPREAD_FRAMES }),
    ...stepsWithinInput(turn, turnGains(), { spreadFrames: TURN_SPREAD_FRAMES }),
    ...stillWithoutInput(turn, { easeFrames: TURN_SPREAD_FRAMES }),
    ...holdsStill(turn, ["x", "y", "scale"]),
    ...noJumpAtRelease(turn, yaw),
    ...coastOnlySlows(turn, yaw),
    ...settlesWithin(turn, COAST_FRAMES),
  ];
}

/** Wheel ticks one way over `anchor` (`fromCanvasMiddle`, or `fromHexCorner` on Hex), eased by the map. */
export function wheelZoomProblems(zoom: GestureRecording, anchor: Point): string[] {
  return [
    ...everyValueFinite(zoom),
    ...stepsWithinInput(zoom, wheelGains(), { spreadFrames: ZOOM_EASE_FRAMES }),
    ...stillWithoutInput(zoom, { easeFrames: ZOOM_EASE_FRAMES }),
    ...zoomsOneWayAbout(zoom, anchor),
    ...settlesWithin(zoom, ZOOM_EASE_FRAMES),
  ];
}

/** How far the wheel asked the zoom to go, in log scale. */
export const askedZoom = (ticks: readonly number[]) => ticks.reduce((sum, tick) => sum + tick, 0) * wheelGains().scale!.perPx;

/** A point of the page in the pixels the pose is measured in, from the middle of the canvas. An event tells the page whole pixels. */
export async function fromCanvasMiddle(page: Page, canvasSelector: string, at: Point): Promise<Point> {
  const box = (await page.locator(canvasSelector).boundingBox())!;
  return { x: Math.floor(at.x) - box.x - box.width / 2, y: Math.floor(at.y) - box.y - box.height / 2 };
}

/** The ground of the Hex board a point of the page stands on, in the pixels its pose is measured in. */
export async function fromHexCorner(page: Page, canvasSelector: string, at: Point): Promise<Point> {
  const box = (await page.locator(canvasSelector).boundingBox())!;
  const { pitch, pivotY } = await page.evaluate(() =>
    (window as unknown as { __atlasHexRelief: { state: () => { pitch: number; pivotY: number } } }).__atlasHexRelief.state(),
  );
  return { x: at.x - box.x, y: (at.y - box.y - pivotY) / Math.cos(pitch) + pivotY };
}

/** A zoom never turns back on its way, and the ground under `anchor` stays under it on every frame. */
export function zoomsOneWayAbout({ frames }: GestureRecording, anchor: Point, tolerancePx = 0.5): string[] {
  const under = (pose: MapPose) => ({ x: anchor.x / pose.scale + pose.x, y: anchor.y / pose.scale + pose.y });
  const start = under(frames[0]!.pose);
  const way = Math.sign(axisChange(frames[0]!.pose, frames.at(-1)!.pose, "scale"));
  return frames.flatMap(({ pose }, index) => {
    const now = under(pose);
    const slipPx = Math.hypot(now.x - start.x, now.y - start.y) * pose.scale;
    const turnedBack = index > 0 && axisChange(frames[index - 1]!.pose, pose, "scale") * way < -1e-6;
    return [
      ...(slipPx > tolerancePx ? [`frame ${index}: the ground slipped ${slipPx.toFixed(2)} px from under the anchor`] : []),
      ...(turnedBack ? [`frame ${index}: the zoom turned back`] : []),
    ];
  });
}
