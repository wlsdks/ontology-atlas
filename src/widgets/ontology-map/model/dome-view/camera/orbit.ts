import { MOMENTUM_TAU_MS } from '../../motion-physics';
import { TAU, type DomeCoord, type DomeModel } from '../dome-shapes';

/**
 * Neural's clusters are seen from well above, so neighbours stay apart at most turns
 * while each cluster keeps a large share of the frame (`map_layout::neural::volume`).
 */
export const DOME_PITCH_DEFAULT = 0.85;
/** The yaw a dome opens at, before anyone turns it. */
export const DOME_YAW_DEFAULT = 0.55;
/**
 * Pitch stays between 0.15 and 0.95 rad, always looking down: from below the kinds' order
 * reverses, edge-on the cloud collapses into a band, and near the top its height is lost.
 * `resistDomePitch` gives the walls a rubber band.
 */
export const DOME_PITCH_MAX = 0.95;
export const DOME_PITCH_MIN = 0.15;
/**
 * The quarter resistance is linear, so this caps the squash; 0.15 − 0.09 still looks from
 * above, so a pressed wall never shows the planes from underneath.
 */
const DOME_PITCH_OVERSHOOT_CAP = 0.09;

/**
 * Longest programmatic pose move (Home, selection reframe) for up to half a turn; the
 * 420 ms 2D camera cap reads as a whip over that angle.
 */
export const DOME_POSE_MS = 750;
/**
 * Matches three.js OrbitControls' `2π × dx / clientHeight` at a ~900 px canvas (838 px per
 * turn); a constant, so a window resize never changes sensitivity or test results.
 */
export const ORBIT_YAW_PER_PX = 0.0075;
/** Lower than yaw so horizontal stays the primary axis. */
export const ORBIT_PITCH_PER_PX = 0.005;
/**
 * Release projection (Designing Fluid Interfaces, WWDC18 803): compute the natural landing
 * from the release velocity, and only if it is already near a domain's front re-aim the
 * deceleration there. The window stays narrow, or the app moves the place the person set.
 */
const ORBIT_SNAP_WINDOW_RAD = 0.14;
/**
 * The most of its own length a coast is stretched or cut by. A target therefore always lies ahead,
 * the way the hand was going, and a turn let go slowly, or a tilt with no turn in it, is left alone.
 */
const ORBIT_SNAP_COAST_SHARE = 0.5;

export const ORBIT_DECAY_TRAVEL_MS = MOMENTUM_TAU_MS;

export function projectOrbitLanding(yaw: number, yawVel: number): number {
  return yaw + yawVel * ORBIT_DECAY_TRAVEL_MS;
}

/**
 * Past half a turn the person loses which face was in front, so the release velocity is
 * capped to keep the coast within π. The decay stays shared; a drag is never capped.
 */
export const ORBIT_COAST_MAX_RAD = Math.PI;

export function clampOrbitReleaseVelocity(velRadPerMs: number): number {
  const max = ORBIT_COAST_MAX_RAD / ORBIT_DECAY_TRAVEL_MS;
  return Math.max(-max, Math.min(max, velRadPerMs));
}

/**
 * The yaw that brings `coord` to the front, where its depth `r·sin(θ + yaw)` is least (θ + yaw = −π/2);
 * null on the axis, where there is no bearing.
 */
function facingYaw({ px, pz }: DomeCoord): number | null {
  return Math.hypot(px, pz) < 1e-6 ? null : -Math.PI / 2 - Math.atan2(pz, px);
}

/**
 * Where a turn let go at `yaw` comes to rest with one of `domainIds` in front: the one nearest its
 * natural landing, or null when none is near enough and the turn coasts to its own rest.
 */
export function aimOrbitLanding({ coords }: DomeModel, domainIds: readonly string[], yaw: number, yawVel: number): number | null {
  const landing = projectOrbitLanding(yaw, yawVel);
  let reach = Math.min(ORBIT_SNAP_WINDOW_RAD, Math.abs(landing - yaw) * ORBIT_SNAP_COAST_SHARE);
  let aimed: number | null = null;
  for (const id of domainIds) {
    const coord = coords.get(id);
    const facing = coord === undefined ? null : facingYaw(coord);
    if (facing === null) continue;
    const target = domeNearestYawTurn(facing, landing);
    const miss = Math.abs(target - landing);
    if (miss < reach) [reach, aimed] = [miss, target];
  }
  return aimed;
}

/** Below this |yawVel| (rad/ms) a coast ends, or its tail never does: under 0.0015 rad short of where it was going. */
const ORBIT_VEL_EPS = 0.000005;

/** Keeps it from collapsing to edge-on or plan view. */
export function clampDomePitch(pitch: number): number {
  return Math.min(DOME_PITCH_MAX, Math.max(DOME_PITCH_MIN, pitch));
}

/**
 * Past the limit at quarter resistance, like iOS scroll bounds; on release the loop returns
 * exponentially to `clampDomePitch`.
 */
export function resistDomePitch(pitch: number): number {
  if (pitch > DOME_PITCH_MAX)
    return DOME_PITCH_MAX + Math.min(DOME_PITCH_OVERSHOOT_CAP, (pitch - DOME_PITCH_MAX) * 0.25);
  if (pitch < DOME_PITCH_MIN)
    return DOME_PITCH_MIN - Math.min(DOME_PITCH_OVERSHOOT_CAP, (DOME_PITCH_MIN - pitch) * 0.25);
  return pitch;
}

/** Exponential decay, so the feel is dt-independent. */
export function decayOrbitVelocity(velRadPerMs: number, dtMs: number, tauMs = MOMENTUM_TAU_MS): number {
  const v = velRadPerMs * Math.exp(-dtMs / tauMs);
  return Math.abs(v) < ORBIT_VEL_EPS ? 0 : v;
}

/**
 * Semi-implicit critically damped spring, so a dragged node follows as if it had mass and
 * settles on the last pointer target. `angFreq` is `--map-camera-spring-angfreq-interactive`.
 */
export interface DomeDragSpring {
  px: number;
  pz: number;
  vx: number;
  vz: number;
}

export function stepDomeDragSpring(
  spring: DomeDragSpring,
  targetPx: number,
  targetPz: number,
  dtMs: number,
  angFreq: number,
): void {
  const dt = Math.min(dtMs, 64) / 1000;
  const ax = angFreq * angFreq * (targetPx - spring.px) - 2 * angFreq * spring.vx;
  const az = angFreq * angFreq * (targetPz - spring.pz) - 2 * angFreq * spring.vz;
  spring.vx += ax * dt;
  spring.vz += az * dt;
  spring.px += spring.vx * dt;
  spring.pz += spring.vz * dt;
}

/** Keeps a programmatic rotation from taking the long way round. */
export function domeNearestYawTurn(target: number, current: number): number {
  return target + Math.round((current - target) / TAU) * TAU;
}

/**
 * Brings the node to the front the short way. A far-side node would otherwise grow under zoom yet
 * stay hidden. On the axis there is no reason to rotate.
 */
export function domeFocusYaw(coord: DomeCoord, currentYaw: number): number {
  const facing = facingYaw(coord);
  return facing === null ? currentYaw : domeNearestYawTurn(facing, currentYaw);
}
