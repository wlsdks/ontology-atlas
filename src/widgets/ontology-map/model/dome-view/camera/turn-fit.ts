import { DOME_FOCAL } from './projection';
import type { DomeModel } from '../dome-shapes';

/** World units, y down, as the camera sees them. */
export interface ViewBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** What a fit may use, px from the canvas's centre: the free area the rest pose stays in and the canvas a turn stays on. */
export interface TurnFitRoom {
  centreX: number;
  centreY: number;
  halfW: number;
  halfH: number;
  canvasHalfW: number;
  canvasHalfH: number;
}

/**
 * How far a point `radius` from the spin axis and `height` up it is drawn from the axis's centre
 * over a whole turn, and its lens scale there. Its drawn height only rises as it swings from the
 * near end to the far end, so those two ends are the extremes. Exact, O(1).
 */
export function turnSweep(radius: number, height: number, cosPitch: number, sinPitch: number, focal: number) {
  const toLens = focal - height * sinPitch;
  const reach = radius * cosPitch;
  const farScale = focal / (toLens + reach);
  const nearScale = focal / (toLens - reach);
  const sideSquared = toLens * toLens - reach * reach;
  return {
    up: (height * cosPitch + radius * sinPitch) * farScale,
    farScale,
    down: (radius * sinPitch - height * cosPitch) * nearScale,
    nearScale,
    side: (radius * focal) / Math.sqrt(sideSquared),
    sideScale: (focal * toLens) / sideSquared,
  };
}

/** The box every concept's centre stays in over a whole turn at `pitch`; null with no concept. O(nodes). */
export function domeTurnBounds(model: DomeModel, pitch: number): ViewBox | null {
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  let side = 0;
  let up = -Infinity;
  let down = -Infinity;
  for (const coord of model.coords.values()) {
    const swept = turnSweep(Math.hypot(coord.px, coord.pz), coord.py, cosPitch, sinPitch, DOME_FOCAL);
    side = Math.max(side, swept.side);
    up = Math.max(up, swept.up);
    down = Math.max(down, swept.down);
  }
  if (!Number.isFinite(up)) return null;
  return {
    minX: model.centerX - side * model.unit,
    maxX: model.centerX + side * model.unit,
    minY: model.centerY - up * model.unit,
    maxY: model.centerY + down * model.unit,
  };
}

/** One screen axis of a fit: what the rest pose and the whole turn span, and the room each has. */
interface FitAxis {
  restLow: number;
  restHigh: number;
  turnLow: number;
  turnHigh: number;
  centre: number;
  half: number;
  canvasHalf: number;
}

const acrossOf = (rest: ViewBox, turn: ViewBox, room: TurnFitRoom): FitAxis => ({
  restLow: rest.minX, restHigh: rest.maxX, turnLow: turn.minX, turnHigh: turn.maxX,
  centre: room.centreX, half: room.halfW, canvasHalf: room.canvasHalfW,
});

const downOf = (rest: ViewBox, turn: ViewBox, room: TurnFitRoom): FitAxis => ({
  restLow: rest.minY, restHigh: rest.maxY, turnLow: turn.minY, turnHigh: turn.maxY,
  centre: room.centreY, half: room.halfH, canvasHalf: room.canvasHalfH,
});

/** Each limit is one edge of the rest pose or the turn against an edge it must not cross while another holds. */
function axisScale({ restLow, restHigh, turnLow, turnHigh, centre, half, canvasHalf }: FitAxis): number {
  return Math.min(
    (2 * half) / Math.max(1e-6, restHigh - restLow),
    (2 * canvasHalf) / Math.max(1e-6, turnHigh - turnLow),
    (canvasHalf + half + centre) / Math.max(1e-6, restHigh - turnLow),
    (canvasHalf + half - centre) / Math.max(1e-6, turnHigh - restLow),
  );
}

function axisCentre({ restLow, restHigh, turnLow, turnHigh, centre, half, canvasHalf }: FitAxis, scale: number): number {
  const lowest = Math.max(restHigh - (centre + half) / scale, turnHigh - canvasHalf / scale);
  const highest = Math.min(restLow - (centre - half) / scale, turnLow + canvasHalf / scale);
  const centred = (restLow + restHigh) / 2 - centre / scale;
  return Math.min(Math.max(centred, lowest), Math.max(lowest, highest));
}

/** The largest zoom at which one camera place holds `rest` in the free area and `turn` on the canvas. O(1). */
export function turnFitScale(rest: ViewBox, turn: ViewBox, room: TurnFitRoom): number {
  return Math.min(axisScale(acrossOf(rest, turn, room)), axisScale(downOf(rest, turn, room)));
}

/** The camera place that centres `rest` in the free area, moved only as far as the turn needs to stay on the canvas. O(1). */
export function turnFitCentre(rest: ViewBox, turn: ViewBox, room: TurnFitRoom, scale: number): { tx: number; ty: number } {
  return { tx: axisCentre(acrossOf(rest, turn, room), scale), ty: axisCentre(downOf(rest, turn, room), scale) };
}
