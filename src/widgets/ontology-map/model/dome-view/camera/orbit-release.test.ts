import { describe, expect, it } from "vitest";

import { DOME_PITCH_MAX, projectOrbitLanding } from "./orbit";
import { stepOrbitRelease } from "./orbit-release";

function pose(overrides: Partial<Parameters<typeof stepOrbitRelease>[0]> = {}) {
  return { yaw: 0, pitch: 0.5, yawVel: 0, pitchVel: 0, yawSnap: null, yawTarget: 0, pitchTarget: 0.5, ...overrides };
}

describe("stepOrbitRelease", () => {
  it("coasts on the release velocity, decays it and keeps the drag target on the pose", () => {
    const dome = pose({ yawVel: 0.001 });
    stepOrbitRelease(dome, 16);
    expect(dome.yaw).toBeCloseTo(0.016, 12);
    expect(dome.yawVel).toBeGreaterThan(0);
    expect(dome.yawVel).toBeLessThan(0.001);
    expect(dome.yawTarget).toBe(dome.yaw);
    expect(dome.pitchTarget).toBe(dome.pitch);
  });

  it.each([
    { coast: "stretched by half", ahead: 1.5 },
    { coast: "left as it was", ahead: 1 },
    { coast: "cut by half", ahead: 0.5 },
  ])("carries on at the hand's speed and only slows until the domain, the coast $coast", ({ ahead }) => {
    for (const yawVel of [0.0016, -0.0016, 0.017]) {
      for (const dtMs of [8, 16, 33]) {
        const target = projectOrbitLanding(0, yawVel) * ahead;
        const dome = pose({ yawVel, yawSnap: target });
        const steps: number[] = [];
        while (dome.yawSnap !== null && steps.length < 1000) {
          const before = dome.yaw;
          stepOrbitRelease(dome, dtMs);
          steps.push((dome.yaw - before) * Math.sign(yawVel));
        }
        const of = `${yawVel} rad/ms, ${dtMs} ms frames`;
        const asked = Math.abs(yawVel) * dtMs;
        expect(steps[0], of).toBeLessThanOrEqual(asked);
        expect(steps[0], of).toBeGreaterThan(asked * 0.8);
        expect(steps.every((step, at) => step > 0 && step <= (steps[at - 1] ?? asked)), `${of}: never faster, never back`).toBe(true);
        expect(Math.abs(target) - Math.abs(dome.yaw), of).toBeGreaterThanOrEqual(0);
        expect(Math.abs(target - dome.yaw), of).toBeLessThan(0.0015);
        expect(steps.length * dtMs, `${of}: at rest in`).toBeLessThan(2300);
        expect(dome.yawVel).toBe(0);
      }
    }
  });

  it("springs a pitch pushed past the limit back toward it and drops its velocity", () => {
    const dome = pose({ pitch: DOME_PITCH_MAX + 0.2, pitchVel: 0.0001 });
    stepOrbitRelease(dome, 16);
    expect(dome.pitch).toBeGreaterThan(DOME_PITCH_MAX);
    expect(dome.pitch).toBeLessThan(DOME_PITCH_MAX + 0.2);
    expect(dome.pitchVel).toBe(0);
  });

  it("springs the pitch back the same way while it is on its way to a domain", () => {
    const dome = pose({ pitch: DOME_PITCH_MAX + 0.2, pitchVel: 0.0001, yawVel: 0.004, yawSnap: 0.7 });
    stepOrbitRelease(dome, 16);
    expect(dome.pitch).toBeGreaterThan(DOME_PITCH_MAX);
    expect(dome.pitch).toBeLessThan(DOME_PITCH_MAX + 0.2);
    expect(dome.pitchVel).toBe(0);
    expect(dome.pitchTarget).toBe(dome.pitch);
  });
});
