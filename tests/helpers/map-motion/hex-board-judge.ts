/**
 * What a drawn frame of the Hex board must hold, read from figures alone: the simulated tests hand
 * it the frames they draw and the browser specs those a page painted.
 */

export type Point = [number, number];

/** One drawn prism: its top and its walls, in canvas px, in the order they are painted. */
export interface Face {
  id: string;
  top: Point[];
  walls: Point[][];
}

/** A deterministic 0 to 1 sequence, so a failing pick repeats. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function inside([x, y]: Point, polygon: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The prism on top at `point`: the last painted whose top or wall covers it. */
export function prismAt(point: Point, painted: readonly Face[]): string | null {
  for (let i = painted.length - 1; i >= 0; i -= 1) {
    const face = painted[i]!;
    if (inside(point, face.top) || face.walls.some((wall) => inside(point, wall))) return face.id;
  }
  return null;
}

/** Up to `perKind` points on tops and as many on walls, chosen by `seed`, each one `canPress` allows. */
export async function pointsOnPrisms(painted: readonly Face[], seed: number, perKind: number, canPress: (point: Point) => boolean | Promise<boolean>): Promise<Point[]> {
  const random = seeded(seed);
  const shuffled = [...painted].sort(() => random() - 0.5);
  const tops: Point[] = [];
  for (const { top } of shuffled) {
    if (tops.length >= perKind) break;
    const middle: Point = [top.reduce((sum, corner) => sum + corner[0], 0) / top.length, top.reduce((sum, corner) => sum + corner[1], 0) / top.length];
    if (await canPress(middle)) tops.push(middle);
  }
  const sides: Point[] = [];
  const between = (from: Point, to: Point, share: number): Point => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
  for (const { walls } of shuffled.filter((face) => face.walls.length > 0)) {
    if (sides.length >= perKind) break;
    const wall = walls[Math.floor(random() * walls.length)]!;
    const along = 0.2 + random() * 0.6;
    const down = 0.2 + random() * 0.6;
    const point = between(between(wall[0]!, wall[1]!, along), between(wall[3]!, wall[2]!, along), down);
    if (await canPress(point)) sides.push(point);
  }
  return [...tops, ...sides];
}

/** Each pair of name plates that cover each other, by the ids they name; a box is `x,y,w,h`. */
export function plateOverlaps(plates: readonly { id: string; box: string }[]): string[] {
  const boxes = plates.filter(({ box }) => box !== "").map(({ id, box }) => {
    const [x, y, w, h] = box.split(",").map(Number) as [number, number, number, number];
    return { id, x, y, w, h };
  });
  return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.id} over ${b.id}`));
}
