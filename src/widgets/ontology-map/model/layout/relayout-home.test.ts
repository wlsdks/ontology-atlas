import { describe, expect, it } from "vitest";

import { createHomeGlide, createHomeSpring, isHomeSpringConverged, stepHomeGlide, stepHomeSpring } from "./relayout-home";

/**
 * Auto-arrange springs each displaced node back to its `homeX`/`homeY` with the
 * camera's `shared/lib/map-canvas/camera/spring.ts` `stepSpring`, so the approach is monotonic and never pops.
 */
describe("stepHomeSpring / isHomeSpringConverged", () => {
  // The caller passes `--map-camera-spring-angfreq-transition`; any critical value serves here.
  const ANGULAR_FREQUENCY = 2.941;
  const DAMPING = 1.0;

  it("converges to the home coordinate after enough steps", () => {
    let state = createHomeSpring(500, -300);
    const homeX = 0;
    const homeY = 0;
    for (let i = 0; i < 300; i += 1) {
      state = stepHomeSpring(state, homeX, homeY, 1 / 60, ANGULAR_FREQUENCY, DAMPING);
    }
    expect(state.x.value).toBeCloseTo(homeX, 1);
    expect(state.y.value).toBeCloseTo(homeY, 1);
    expect(isHomeSpringConverged(state, homeX, homeY, 0.5)).toBe(true);
  });

  it("is not converged immediately after a large displacement", () => {
    const state = createHomeSpring(500, -300);
    expect(isHomeSpringConverged(state, 0, 0, 0.5)).toBe(false);
  });

  it("starts exactly at the seeded position with zero velocity", () => {
    const state = createHomeSpring(12, 34);
    expect(state.x).toEqual({ value: 12, velocity: 0 });
    expect(state.y).toEqual({ value: 34, velocity: 0 });
  });

  it("moves monotonically closer to home each step (no overshoot pop) for a critically damped step", () => {
    let state = createHomeSpring(100, 0);
    let previousDistance = Infinity;
    for (let i = 0; i < 60; i += 1) {
      state = stepHomeSpring(state, 0, 0, 1 / 60, ANGULAR_FREQUENCY, DAMPING);
      const distance = Math.abs(state.x.value);
      expect(distance).toBeLessThanOrEqual(previousDistance + 1e-9);
      previousDistance = distance;
    }
  });
});

describe("stepHomeGlide", () => {
  it("reaches home in 360 ms and never passes it", () => {
    const { glide } = createHomeGlide(100, 0, 1_000);
    const xs = [1_000, 1_090, 1_180, 1_270, 1_360, 1_400].map((now) => stepHomeGlide(glide!, 0, 0, now).x.value);
    expect(xs[0]).toBe(100);
    expect(xs.slice(-2)).toEqual([0, 0]);
    expect(xs).toEqual(xs.toSorted((a, b) => b - a));
    expect(isHomeSpringConverged(stepHomeGlide(glide!, 0, 0, 1_360), 0, 0, 0.5)).toBe(true);
  });
});
