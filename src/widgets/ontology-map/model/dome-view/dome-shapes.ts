/**
 * Neural, the opt-in 3D view, where relations place each concept. Opt-in because 3D multiplies
 * edge crossings (`docs/DECISIONS.md`). Draw, hit test and instrumentation share one frame map
 * (`DomeRuntime.frame`).
 */
export type DomeViewKind = 'project' | 'domain' | 'capability' | 'element';

export const TAU = Math.PI * 2;

/**
 * Each kind's height and ring radius, which the camera frames and turns by. Where a concept starts
 * before relations pull it is Rust's own (`map_layout::neural`).
 */
export const DOME_PLANE: Readonly<Record<DomeViewKind, { y: number; r: number }>> = {
  project: { y: 118.4, r: 0 },
  domain: { y: 44.8, r: 148 },
  capability: { y: -38.4, r: 192 },
  element: { y: -120, r: 224 },
};

export interface DomeCoord {
  px: number;
  py: number;
  pz: number;
}

export interface DomeModel {
  /** The cloud sits on it, for camera continuity. */
  centerX: number;
  centerY: number;
  /** Sized so the element ring overlaps the 2D layout radius. */
  unit: number;
  coords: Map<string, DomeCoord>;
}
