import type { DomeCoord, DomeModel } from './dome-shapes';
import { DOME_ASSEMBLE_TOTAL_MS } from './frame';
import { createDomeRuntime, type DomeRuntime } from './runtime';

/**
 * How the cloud stood when the person went to another screen: its place and size over the flat map,
 * its turn and tilt, the fit its zoom and cells are measured from, and the views a deselect and
 * Escape go back to. Worked out again on the way back, each of them would come out different.
 */
export type LeftDome = Pick<DomeModel, 'centerX' | 'centerY' | 'unit'> &
  Pick<DomeRuntime, 'yaw' | 'pitch' | 'fitScale' | 'restFit' | 'nudgeReturn' | 'flight'>;

export function leftDomeOf(dome: DomeRuntime, heading: { yaw: number; pitch: number }): LeftDome {
  const { centerX, centerY, unit } = dome.model;
  const { fitScale, restFit, nudgeReturn, flight } = dome;
  return { centerX, centerY, unit, yaw: heading.yaw, pitch: heading.pitch, fitScale, restFit, nudgeReturn, flight };
}

/**
 * The cloud the person comes back to, already assembled. `camera` was held on `canvas` before they
 * left, so the first frame does not take it for one a hand has just let go of.
 */
export function standLeftDome(
  left: LeftDome,
  coords: Map<string, DomeCoord>,
  camera: NonNullable<DomeRuntime['restingTarget']>,
  canvas: NonNullable<DomeRuntime['restingCanvas']>,
): DomeRuntime {
  const { centerX, centerY, unit, ...stood } = left;
  return {
    ...createDomeRuntime({ centerX, centerY, unit, coords }),
    ...stood,
    yawTarget: stood.yaw,
    pitchTarget: stood.pitch,
    restingTarget: camera,
    restingCanvas: canvas,
    rampClock: DOME_ASSEMBLE_TOTAL_MS,
    entryArmed: false,
  };
}
