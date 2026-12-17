import { describe, expect, it } from "vitest";

import { MOTION } from "@/shared/motion/tokens";

import {
  ZOOM_STEP_TAU_MS,
  easeZoomScale,
  springAngularFrequency,
  zoomStepProgress,
} from "./motion-physics";


describe("springAngularFrequency", () => {
  it("is the reciprocal of response (ω = 1/response, rad/s)", () => {
    expect(springAngularFrequency({ damping: 1, response: 0.34 })).toBeCloseTo(2.941, 3);
    expect(springAngularFrequency({ damping: 1, response: 0.5 })).toBe(2);
  });

  it("shrinks ω as response grows (a longer response settles slower)", () => {
    expect(springAngularFrequency({ damping: 1, response: 0.2 })).toBeGreaterThan(
      springAngularFrequency({ damping: 1, response: 0.4 }),
    );
  });
});

describe("zoom step easing", () => {
  it("lands 95% of a step within the fast motion duration and settles exactly", () => {
    expect(zoomStepProgress(MOTION.fast.duration * 1000)).toBeCloseTo(0.95, 2);
    expect(zoomStepProgress(ZOOM_STEP_TAU_MS * 7)).toBe(1);
  });

  it("starts at once and never runs backwards for a frame stamped before the input", () => {
    expect(zoomStepProgress(-5)).toBe(0);
    expect(zoomStepProgress(8.3)).toBeGreaterThan(0.15);
  });

  it("interpolates the scale in log space, so equal steps feel equal in and out", () => {
    expect(easeZoomScale(1, 4, 0.5)).toBeCloseTo(2, 12);
    expect(easeZoomScale(4, 1, 0.5)).toBeCloseTo(2, 12);
    expect(easeZoomScale(1.5, 3, 0)).toBe(1.5);
    expect(easeZoomScale(1.5, 3, 1)).toBeCloseTo(3, 12);
  });
});
