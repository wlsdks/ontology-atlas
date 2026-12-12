import { describe, expect, it } from "vitest";
import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { CameraTween } from "./camera-easing";
import { keyboardZoomTarget } from "./keyboard-zoom-target";

const viewport = { width: 1440, height: 900 };
const still = (value: number) => ({ value, velocity: 0 });
const overview: CameraAxes = { x: still(-255), y: still(-39), scale: still(0.31) };

const towardStep: CameraTween = {
  start: { x: -256, y: -44, scale: 0.3 },
  target: { x: -198, y: 173, scale: 0.65 },
  startMs: 0,
  durationMs: 400,
};

const placeOf = (point: { x: number; y: number }, { tx, ty, tscale }: CameraTarget) => ({
  x: (point.x - tx) * tscale,
  y: (point.y - ty) * tscale,
});

describe("keyboardZoomTarget", () => {
  it("at rest, keeps a concept framed left of its panel where it is, however far the keys zoom in", () => {
    const framed: CameraAxes = { x: still(300), y: still(0), scale: still(1) };
    const selected = { x: 108, y: 40 };
    const { target } = keyboardZoomTarget(framed, null, selected, viewport, 5);
    expect(target.tscale).toBe(5);
    expect(placeOf(selected, target).x).toBeCloseTo(-192, 6);
    expect(placeOf(selected, target).y).toBeCloseTo(40, 6);
  });

  it("mid-move, keeps the concept where the move was taking it, not where it is drawn now", () => {
    const steppedTo = { x: -208, y: 194 };
    const { target } = keyboardZoomTarget(overview, towardStep, steppedTo, viewport, 2.82);
    expect(placeOf(steppedTo, target).x).toBeCloseTo(-10 * 0.65, 6);
    expect(placeOf(steppedTo, target).y).toBeCloseTo(21 * 0.65, 6);
  });

  it("zooms about the middle when nothing is selected, or the reader has moved the selection off the canvas", () => {
    const middle = { tx: -255, ty: -39, tscale: 0.4 };
    expect(keyboardZoomTarget(overview, null, null, viewport, 0.4).target).toEqual(middle);
    expect(keyboardZoomTarget(overview, null, { x: 4000, y: 0 }, viewport, 0.4).target).toEqual(middle);
  });
});
