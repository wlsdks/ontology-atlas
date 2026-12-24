/**
 * Auto-arrange springs each node back to its `homeX`/`homeY` (`topology-world.ts`, the
 * layout coordinate cached at build time) with the camera's `shared/lib/map-canvas/camera/spring.ts` primitive.
 * The caller (`use-topology-loop.ts`) owns the per-node state and stops once all converge.
 */

import { MOTION } from "@/shared/motion";
import { easeMotion } from "@/shared/motion/ease";
import { stepSpring, type SpringAxisState } from "@/shared/lib/map-canvas/camera/spring";

export interface HomeSpringState {
  x: SpringAxisState;
  y: SpringAxisState;
  /** Where and when a glide of a fixed time began; without one the spring decides. */
  glide?: { x: number; y: number; at: number };
}

/** Seeded at the current, possibly displaced, position with zero velocity. */
export function createHomeSpring(currentX: number, currentY: number): HomeSpringState {
  return { x: { value: currentX, velocity: 0 }, y: { value: currentY, velocity: 0 } };
}

/** A concept's way home in one `MOTION.slow`, for a domain laid out again while the person watches. */
export function createHomeGlide(x: number, y: number, at: number): HomeSpringState {
  return { ...createHomeSpring(x, y), glide: { x, y, at } };
}

export function stepHomeGlide(glide: NonNullable<HomeSpringState["glide"]>, homeX: number, homeY: number, now: number): HomeSpringState {
  const share = easeMotion(Math.min(1, Math.max(0, (now - glide.at) / (MOTION.slow.duration * 1000))));
  return { ...createHomeSpring(glide.x + (homeX - glide.x) * share, glide.y + (homeY - glide.y) * share), glide };
}

export function stepHomeSpring(
  state: HomeSpringState,
  homeX: number,
  homeY: number,
  dt: number,
  angularFrequency: number,
  damping: number,
): HomeSpringState {
  return {
    x: stepSpring(state.x, homeX, dt, angularFrequency, damping),
    y: stepSpring(state.y, homeY, dt, angularFrequency, damping),
  };
}

/** The caller can drop the entry once both axes are within `epsilon`. */
export function isHomeSpringConverged(state: HomeSpringState, homeX: number, homeY: number, epsilon: number): boolean {
  return Math.abs(state.x.value - homeX) < epsilon && Math.abs(state.y.value - homeY) < epsilon;
}
