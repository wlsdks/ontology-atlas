import type { Box, Point } from "../dial-shapes";

export function quadAt(p0: Point, c: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
}

function quadPiece(p0: Point, c: Point, p1: Point, t0: number, t1: number): [Point, Point, Point] {
  return [
    quadAt(p0, c, p1, t0),
    {
      x: (1 - t0) * (1 - t1) * p0.x + ((1 - t0) * t1 + t0 * (1 - t1)) * c.x + t0 * t1 * p1.x,
      y: (1 - t0) * (1 - t1) * p0.y + ((1 - t0) * t1 + t0 * (1 - t1)) * c.y + t0 * t1 * p1.y,
    },
    quadAt(p0, c, p1, t1),
  ];
}

export function quadLength(p0: Point, c: Point, p1: Point): number {
  let curveLength = 0;
  let previous = p0;
  for (let i = 1; i <= 16; i += 1) {
    const q = quadAt(p0, c, p1, i / 16);
    curveLength += Math.hypot(q.x - previous.x, q.y - previous.y);
    previous = q;
  }
  return curveLength;
}

export function trimmedPiece(p0: Point, c: Point, p1: Point, trimStart: number, trimEnd: number): [Point, Point, Point] | null {
  const length = quadLength(p0, c, p1);
  if (length < 1) return null;
  return quadPiece(p0, c, p1, Math.min(0.45, trimStart / length), Math.max(0.55, 1 - trimEnd / length));
}

export function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

export function inside(box: Box, rect: Box): boolean {
  return box.minX >= rect.minX && box.maxX <= rect.maxX && box.minY >= rect.minY && box.maxY <= rect.maxY;
}

/** Whether any of `lines` enters `box`, one pixel inside its edge. */
export function crossesBox(lines: readonly (readonly Point[])[], box: Box): boolean {
  const b = { minX: box.minX + 1, maxX: box.maxX - 1, minY: box.minY + 1, maxY: box.maxY - 1 };
  for (const pts of lines) {
    for (let k = 0; k < pts.length - 1; k += 1) {
      const p = pts[k]!;
      const q = pts[k + 1]!;
      if (Math.max(p.x, q.x) < b.minX || Math.min(p.x, q.x) > b.maxX || Math.max(p.y, q.y) < b.minY || Math.min(p.y, q.y) > b.maxY) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (const [pp, qq] of [[-dx, p.x - b.minX], [dx, b.maxX - p.x], [-dy, p.y - b.minY], [dy, b.maxY - p.y]] as const) {
        if (pp === 0) {
          if (qq < 0) hit = false;
          continue;
        }
        const r = qq / pp;
        if (pp < 0) {
          if (r > t1) hit = false;
          else if (r > t0) t0 = r;
        } else if (r < t0) hit = false;
        else if (r < t1) t1 = r;
      }
      if (hit) return true;
    }
  }
  return false;
}
