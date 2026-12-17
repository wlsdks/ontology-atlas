import type { HexBoardLayout } from "./hex-board-shapes";
import { hexKey, SQRT3 } from "./hex-grid";

export type HexWalkDirection = "up" | "down" | "left" | "right";

/**
 * ↑/↓ are axial `(0,∓1)`; → is `(1,0)` or `(1,−1)`, whichever is nearer the starting row
 * (← mirrors). With no neighbour that way, the walk crosses the moat to the nearest tile
 * (projection plus a doubled orthogonal penalty, the flat map's rule) (spec §6).
 */
export function hexNeighborInDirection(
  layout: HexBoardLayout,
  fromId: string,
  direction: HexWalkDirection,
  rowY: number | null = null,
): string | null {
  const from = layout.byId.get(fromId);
  if (!from) return null;
  const at = (dq: number, dr: number) => layout.occupied.get(hexKey(from.q + dq, from.r + dr)) ?? null;
  const row = rowY ?? from.y;
  let direct: string | null = null;
  if (direction === "up") direct = at(0, -1);
  else if (direction === "down") direct = at(0, 1);
  else {
    const s = direction === "right" ? 1 : -1;
    const a = at(s, 0);
    const b = at(s, -s);
    const ay = from.y + (SQRT3 / 2) * s;
    const by = from.y - (SQRT3 / 2) * s;
    const aNear = Math.abs(ay - row) <= Math.abs(by - row);
    direct = aNear ? (a ?? b) : (b ?? a);
  }
  if (direct) return direct;
  const axis = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[direction];
  let best: string | null = null;
  let bestCost = Infinity;
  for (const t of layout.tiles) {
    if (t.id === fromId) continue;
    const dx = t.x - from.x;
    const dy = t.y - from.y;
    const along = dx * axis[0]! + dy * axis[1]!;
    if (along <= 0) continue;
    const across = Math.abs(dx * axis[1]! - dy * axis[0]!);
    if (across > along * Math.tan(Math.PI / 3)) continue;
    const cost = along + across * 2;
    if (cost < bestCost || (cost === bestCost && best !== null && t.id < best)) {
      bestCost = cost;
      best = t.id;
    }
  }
  return best;
}
