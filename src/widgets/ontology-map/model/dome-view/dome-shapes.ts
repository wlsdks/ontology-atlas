import type { DomeCoord, DomeInputNode, DomeViewKind } from './dome-seed';

/**
 * Neural, the opt-in 3D view, where relations place each concept. Opt-in because 3D multiplies
 * edge crossings (`docs/DECISIONS.md`). Draw, hit test and instrumentation share one frame map
 * (`DomeRuntime.frame`).
 */
export type { DomeCoord, DomeInputNode, DomeViewKind };

export interface DomeModel {
  /** The cloud sits on it, for camera continuity. */
  centerX: number;
  centerY: number;
  /** Sized so the element ring overlaps the 2D layout radius. */
  unit: number;
  coords: Map<string, DomeCoord>;
}
