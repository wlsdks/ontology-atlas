import { between, clamp, easeInOut, easeOut, mix, smooth } from '../../../../lib/scene/easing';

/** When each thing of the scene happens, in seconds, and how strong each of its lights is then. */

export const TOTAL_MS = 5300;
/** The agent's light leaves the written task. */
export const DEPARTURE = 1.04;
/** The agent's light goes out and the land goes dark. */
export const NIGHTFALL = 3.2;
/** What was left out is lit from behind. */
export const ECLIPSE = 3.95;
/** What was not checked appears. */
export const UNCHECKED = 4.6;

export interface Lights {
  readonly t: number;
  /** The agent's own light, on until nightfall. */
  readonly agent: number;
  readonly night: number;
  /** The rim of the eclipse, then the light it throws and how far over the map that has come. */
  readonly rim: number;
  readonly sun: number;
  readonly reach: number;
}

export function lightsAt(t: number): Lights {
  return {
    t,
    agent: 1 - smooth(between(t, NIGHTFALL, NIGHTFALL + 0.4)),
    night: smooth(between(t, NIGHTFALL + 0.05, NIGHTFALL + 0.6)),
    rim: between(t, ECLIPSE, ECLIPSE + 0.42),
    sun: easeOut(between(t, ECLIPSE + 0.2, ECLIPSE + 0.95)),
    reach: 2100 * easeInOut(between(t, ECLIPSE + 0.12, ECLIPSE + 1.15)),
  };
}

/** What is left at night of something that is whole by day. */
export const atNight = (lights: Lights, left: number): number => mix(1, left, lights.night);

/** How much of the eclipse's light falls on a place so far from it. */
export function sunAt(lights: Lights, distance: number): number {
  const arrived = clamp((lights.reach - distance) / 160);
  return arrived ? (lights.sun * arrived) / (1 + (distance / 185) ** 1.7) : 0;
}
