import { clamp } from '../../../../lib/scene/easing';
import { RADIAN } from '../light';

/** A point on the middle line of the slip as it is seen on the stage. */
export interface SlipPoint {
  x: number;
  y: number;
  width: number;
  /** How far the paper has fallen back from upright, in radians. */
  tilt: number;
  /** Which part of the slip is here, in its own units from its head. */
  place: number;
}

export interface Stance {
  /** How much of the slip is out, of its full length. */
  out: number;
  full: number;
  /** The slip's own width. */
  width: number;
  /** The middle of the slot it stands in, and how large the slip is drawn. */
  slotX: number;
  slotY: number;
  scale: number;
  /** The answer to a pointer: to the side, and up from lying back. */
  lean: number;
  lift: number;
  /** The tremble of the last push, in degrees. */
  shake: number;
}

const EYE_DISTANCE = 1500;

/** The slip from the slot to its head: straight out, then falling back toward its free end. */
export function bendSlip({ out, full, width, slotX, slotY, scale, lean, lift, shake }: Stance): SlipPoint[] {
  const steps = Math.max(6, Math.ceil(out / 2));
  const step = out / steps;
  const weight = Math.min(1, out / 300);
  const points: SlipPoint[] = [];
  let up = 0;
  let back = 0;
  for (let at = 0; at <= steps; at += 1) {
    const along = at * step;
    const place = out - along;
    const free = clamp(1 - place / 150);
    const tilt = (2 + weight * (50 - 26 * lift) * free * free + 2.4 * Math.sin((along / full) * 3.1) + ((shake * along) / full) * 1.4) * RADIAN;
    const nearness = EYE_DISTANCE / (EYE_DISTANCE + back * 1.1);
    points.push({
      x: slotX + lean * 26 * scale * (along / full) ** 2,
      y: slotY - up * scale * nearness,
      width: width * scale * nearness,
      tilt,
      place,
    });
    up += step * Math.cos(tilt);
    back += step * Math.sin(tilt);
  }
  return points;
}
