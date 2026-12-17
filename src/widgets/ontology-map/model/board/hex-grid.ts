/**
 * Flat-top hexagons in axial `(q, r)` unit space (circumradius 1), so a board is laid out once and
 * drawn at any cell size R. Corner `i` at `i·60°` (y down). Rust gives every tile its centre
 * (`src-tauri/crates/map-layout/src/hex/grid.rs`); here is what drawing a cell needs.
 */

export type Axial = readonly [number, number];

export const SQRT3 = Math.sqrt(3);

export const HEX_NEIGHBORS: readonly Axial[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export const hexKey = (q: number, r: number): string => `${q},${r}`;

/** `radius − |dy|/√3`, since the corners sit on the horizontal axis. */
export function hexHalfWidthAt(radius: number, dy: number): number {
  return radius - Math.abs(dy) / SQRT3;
}

