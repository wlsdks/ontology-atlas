import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { CameraTween } from "./camera-easing";

interface Point {
  x: number;
  y: number;
}

export interface KeyboardZoom {
  target: CameraTarget;
  /** The world point that keeps its place on screen. */
  held: Point;
  /** That place, in pixels from the middle of the canvas. */
  offset: Point;
}

/**
 * Where a zoom key aims the camera. A key has no pointer to zoom about, so the selected concept keeps
 * its place on screen: about the middle, each step would push a concept beside its panel further out
 * until it left the canvas. With nothing selected, or a selection already off the canvas, the middle
 * stays put. A move still running is judged by the view it was going to.
 */
export function keyboardZoomTarget(
  camera: CameraAxes,
  running: CameraTween | null,
  selected: Point | null,
  viewport: { width: number; height: number },
  scale: number,
): KeyboardZoom {
  const view = running?.target ?? { x: camera.x.value, y: camera.y.value, scale: camera.scale.value };
  let held: Point = { x: view.x, y: view.y };
  let offset: Point = { x: 0, y: 0 };
  if (selected !== null) {
    const place = { x: (selected.x - view.x) * view.scale, y: (selected.y - view.y) * view.scale };
    if (Math.abs(place.x) <= viewport.width / 2 && Math.abs(place.y) <= viewport.height / 2) {
      held = { x: selected.x, y: selected.y };
      offset = place;
    }
  }
  return { target: { tx: held.x - offset.x / scale, ty: held.y - offset.y / scale, tscale: scale }, held, offset };
}
