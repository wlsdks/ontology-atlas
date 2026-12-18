import { ORBIT_PITCH_PER_PX, ORBIT_YAW_PER_PX } from "../../../src/widgets/ontology-map/model/dome-view/camera/orbit";
import { WHEEL_ZOOM_SENSITIVITY } from "../../../src/shared/lib/map-canvas/pointer/wheel";
import { draggedPitch } from "../../../src/widgets/ontology-map/board/relief-pose";
import type { MapAxis } from "./map-pose";

/** What one unit of the hand does to one axis. The product's own constants, so a tuned speed needs no edit here. */
export interface HandGain {
  hand: "x" | "y" | "wheel";
  /** Axis units (`axisChange`) per hand pixel, signed. */
  perPx: number;
}

export type HandGains = Partial<Record<MapAxis, HandGain>>;

/** Panning: the ground stays under the hand, so the camera goes the other way. */
export const panGains = (dragSpeed = 1): HandGains => ({
  x: { hand: "x", perPx: -dragSpeed },
  y: { hand: "y", perPx: -dragSpeed },
});

/** Turning Neural by its grip. */
export const turnGains = (dragSpeed = 1): HandGains => ({
  yaw: { hand: "x", perPx: ORBIT_YAW_PER_PX * dragSpeed },
  pitch: { hand: "y", perPx: ORBIT_PITCH_PER_PX * dragSpeed },
});

/** Tilting the Hex board with Shift held: the hand going up raises it. */
export const tiltGains = (): HandGains => ({ pitch: { hand: "y", perPx: -draggedPitch(0, 1) } });

/** Zooming with a wheel; the axis is the logarithm of the scale. */
export const wheelGains = (zoomSpeed = 1): HandGains => ({
  scale: { hand: "wheel", perPx: -WHEEL_ZOOM_SENSITIVITY * zoomSpeed },
});
