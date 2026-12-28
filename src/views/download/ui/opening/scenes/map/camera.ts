import { between, clamp, easeInOut, easeOutLong, mix } from '../../../../lib/scene/easing';

/** The reader's eye over the map: what it looks at, from how far and how high, at one instant. */
export interface Camera {
  /** How much of the first descent is left, from 1 to 0. */
  readonly descent: number;
  /** The point of the map in the middle of the view. */
  readonly targetX: number;
  readonly targetY: number;
  readonly distance: number;
  readonly sinTilt: number;
  readonly cosTilt: number;
  readonly sinTurn: number;
  readonly cosTurn: number;
  /** How large this stage draws the map: 1 on a stage 900 pixels high. */
  readonly scale: number;
  readonly focus: number;
  /** Where on the stage the target lies. */
  readonly centreX: number;
  readonly centreY: number;
}

/** A point of the map on the stage, in its pixels. */
export interface Point {
  x: number;
  y: number;
  /** Pixels to one map unit at this depth. */
  k: number;
  depth: number;
}

/** What lies nearer to the eye than this is not drawn. */
const NEAREST = 120;
const FOCAL_LENGTH = 1010;

export const newPoint = (): Point => ({ x: 0, y: 0, k: 0, depth: 0 });
export const isInFront = (point: Point): boolean => point.depth >= NEAREST;

/** The camera comes down on the map, follows the agent's light, then turns to what was left out. */
export function cameraAt(t: number, stage: { width: number; height: number; textBottom: number }): Camera {
  const descent = 1 - easeOutLong(between(t, 0, 1.15));
  const follow = easeInOut(between(t, 0.7, 3.0));
  const turn = easeInOut(between(t, 3.2, 4.7));
  const path = (from: number, along: number, to: number) => mix(mix(from, along, follow), to, turn);
  const tilt = path(0.66, 0.6, 0.64) + 0.62 * descent;
  const yaw = path(-0.16, -0.05, 0.05) - 0.34 * descent;
  const scale = clamp(Math.min(stage.height / 900, (stage.width - 48) / 880), 0.8, 1.14);
  return {
    descent,
    targetX: path(190, 90, 258),
    targetY: path(150, 30, 84),
    distance: path(1180, 860, 900) + 620 * descent,
    sinTilt: Math.sin(tilt),
    cosTilt: Math.cos(tilt),
    sinTurn: Math.sin(yaw),
    cosTurn: Math.cos(yaw),
    scale,
    focus: FOCAL_LENGTH * scale,
    centreX: stage.width / 2 - 30 * scale,
    centreY: Math.max(stage.height * 0.705, stage.textBottom + 82 + 187 * scale),
  };
}

/** Where a point of the map falls on the stage. `into` is filled and returned, so a frame need not make one for each place. */
export function project(camera: Camera, x: number, y: number, height = 0, into: Point = newPoint()): Point {
  const fromTargetX = x - camera.targetX;
  const fromTargetY = y - camera.targetY;
  const across = camera.cosTurn * fromTargetX - camera.sinTurn * fromTargetY;
  const away = camera.sinTurn * fromTargetX + camera.cosTurn * fromTargetY;
  const depth = camera.distance + away * camera.cosTilt - height * camera.sinTilt;
  const k = camera.focus / depth;
  into.x = camera.centreX + across * k;
  into.y = camera.centreY - (away * camera.sinTilt + height * camera.cosTilt) * k;
  into.k = k;
  into.depth = depth;
  return into;
}
