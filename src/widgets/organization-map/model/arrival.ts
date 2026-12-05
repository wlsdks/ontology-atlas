import { MOTION } from '@/shared/motion/tokens';

/**
 * Opening the Map settles once: the units and their pools come in first, then their members and
 * the lines, while the camera eases from a little farther out to the fit. One clock from 0 to 1 over
 * `ARRIVAL_SECONDS`; it never restarts (a re-read keeps it at 1), and reduced motion starts at 1.
 */
export const ARRIVAL_SECONDS = MOTION.choreography.duration;
/** Where on the clock the units are fully in, and where the members start. */
const UNITS_IN = 0.45;
const MEMBERS_FROM = 0.25;
/** How much farther out the camera starts than the fit. */
export const ARRIVAL_ZOOM_FROM = 0.9;

/** Ease out: fast at first, settling without overshoot. */
function easeOut(share: number): number {
  const clamped = Math.min(1, Math.max(0, share));
  return 1 - (1 - clamped) ** 3;
}

/** How far a unit (and its pool) has come in at `clock`. */
export function unitsIn(clock: number): number {
  return easeOut(clock / UNITS_IN);
}

/** How far a member and its lines have come in at `clock`. */
export function membersIn(clock: number): number {
  return easeOut((clock - MEMBERS_FROM) / (1 - MEMBERS_FROM));
}

/** The clock after `dt` seconds. */
export function stepArrival(clock: number, dt: number): number {
  return Math.min(1, clock + dt / ARRIVAL_SECONDS);
}
