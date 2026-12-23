import type { DomeRuntime } from "../runtime";
import { clampDomePitch, decayOrbitVelocity } from "./orbit";

type OrbitPose = Pick<DomeRuntime, "yaw" | "pitch" | "yawVel" | "pitchVel" | "yawSnap" | "yawTarget" | "pitchTarget">;

/** Past the pitch limit, spring back exponentially. */
function springPitchIntoRange(dome: OrbitPose, dtMs: number): void {
  const clamped = clampDomePitch(dome.pitch);
  if (clamped !== dome.pitch) {
    dome.pitch += (clamped - dome.pitch) * (1 - Math.exp(-dtMs / 120));
    if (Math.abs(clamped - dome.pitch) < 0.0005) dome.pitch = clamped;
    dome.pitchVel = 0;
  }
}

/**
 * One frame of the turn after the hand lets go, with no pose tween or drag in charge: a coast on the release
 * velocity, or towards the domain the release aimed at (`yawSnap`). The way left and the velocity then shrink
 * by one factor, so the time constant their ratio gives holds to the end: the first frame carries on at the
 * hand's speed, the turn only slows, and it never passes the domain. Both rest at the same speed.
 */
export function stepOrbitRelease(dome: OrbitPose, dtMs: number): void {
  if (dome.yawSnap !== null) {
    const ahead = dome.yawSnap - dome.yaw;
    const tauMs = ahead / dome.yawVel;
    dome.yaw = dome.yawSnap - ahead * Math.exp(-dtMs / tauMs);
    dome.yawVel = decayOrbitVelocity(dome.yawVel, dtMs, tauMs);
    if (dome.yawVel === 0) dome.yawSnap = null;
  } else {
    dome.yaw += dome.yawVel * dtMs;
    dome.yawVel = decayOrbitVelocity(dome.yawVel, dtMs);
  }
  dome.pitch += dome.pitchVel * dtMs;
  dome.pitchVel = decayOrbitVelocity(dome.pitchVel, dtMs);
  springPitchIntoRange(dome, dtMs);
  // Outside a drag the target always follows the current pose, so the next drag does not inherit a stale gap.
  dome.yawTarget = dome.yaw;
  dome.pitchTarget = dome.pitch;
}
