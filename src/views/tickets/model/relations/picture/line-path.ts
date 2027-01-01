import { LINE_CORNER_PX } from './measures';

export type Point = readonly [x: number, y: number];

const round = (value: number) => Math.round(value * 100) / 100;

/** A path through `points` with round corners, as far as the pieces beside them allow. O(points). */
export function roundedPath(points: readonly Point[]): string {
  const towards = (from: Point, to: Point, px: number): Point => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return [from[0] + ((to[0] - from[0]) / length) * px, from[1] + ((to[1] - from[1]) / length) * px];
  };
  const write = ([x, y]: Point) => `${round(x)} ${round(y)}`;
  const inner = points.slice(1, -1).map((corner, at) => {
    const [before, after] = [points[at]!, points[at + 2]!];
    const px = Math.min(LINE_CORNER_PX, Math.hypot(corner[0] - before[0], corner[1] - before[1]) / 2, Math.hypot(after[0] - corner[0], after[1] - corner[1]) / 2);
    return `L${write(towards(corner, before, px))}Q${write(corner)} ${write(towards(corner, after, px))}`;
  });
  return `M${write(points[0]!)}${inner.join('')}L${write(points.at(-1)!)}`;
}
