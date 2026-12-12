import { describe, expect, it } from "vitest";
import type { CameraAxes } from "@/shared/lib/map-canvas/camera/camera";
import type { CameraTween } from "./camera-easing";
import { keyboardZoomTarget } from "./keyboard-zoom-target";

const overview: CameraAxes = {
  x: { value: -255, velocity: 0 },
  y: { value: -39, velocity: 0 },
  scale: { value: 0.31, velocity: 0 },
};

const towardStep: CameraTween = {
  start: { x: -256, y: -44, scale: 0.3 },
  target: { x: -198, y: 173, scale: 0.65 },
  startMs: 0,
  durationMs: 400,
};

describe("keyboardZoomTarget", () => {
  it("lands where the map was heading when the key comes mid-move, so the node it follows stays on the canvas", () => {
    const steppedTo = { x: -208, y: 194 };
    const height = 900;
    const target = keyboardZoomTarget(overview, towardStep, 2.82);
    const screenY = (steppedTo.y - target.ty) * target.tscale + height / 2;
    expect(target).toEqual({ tx: -198, ty: 173, tscale: 2.82 });
    expect(screenY).toBeLessThan(height);
  });

  it("zooms about the middle of the view on screen when nothing is moving it", () => {
    expect(keyboardZoomTarget(overview, null, 0.4)).toEqual({ tx: -255, ty: -39, tscale: 0.4 });
  });
});
