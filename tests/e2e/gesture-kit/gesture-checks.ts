/** Every rule one kind of gesture must keep on Flat, gathered so that each spec asks for all of them. */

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
import { panGains, wheelGains } from "./hand-gains";
import { axisChange, type MapPose } from "./map-pose";

/** A coast of 180 ms time constant falls from the fastest throw to rest in 7 to 8 of them, about 85 frames. */
const COAST_FRAMES = 100;

/** A wheel notch eases in over ln(1000) time constants of 40 ms, 277 ms. */
const ZOOM_EASE_FRAMES = 18;

/** A pan on bare Flat map at 1:1. */
export function flatPanProblems(pan: GestureRecording): string[] {
  const held = pan.frames.filter((frame) => frame.input.held && frame.pose.holds !== "idle").map((frame) => frame.pose.holds);
  return [
    ...(held.length > 0 && held.every((holds) => holds === "pan") ? [] : [`the hand held ${[...new Set(held)].join(", ") || "nothing"}, not the map`]),
    ...everyValueFinite(pan),
    ...followsHand(pan, panGains()),
    ...stepsWithinInput(pan, panGains()),
    ...stillWithoutInput(pan),
    ...holdsStill(pan, ["scale"]),
    ...conceptsRideTheCamera(pan),
    ...noJumpAtRelease(pan, panGains()),
    ...coastOnlySlows(pan, panGains()),
    ...settlesWithin(pan, COAST_FRAMES),
  ];
}

/** Wheel ticks one way over `anchor` (`fromCanvasMiddle`), eased by the map. */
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

/** A point of the page in the pixels the pose is measured in, from the middle of the canvas. */
export async function fromCanvasMiddle(page: Page, canvasSelector: string, at: Point): Promise<Point> {
  const box = (await page.locator(canvasSelector).boundingBox())!;
  return { x: at.x - box.x - box.width / 2, y: at.y - box.y - box.height / 2 };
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
