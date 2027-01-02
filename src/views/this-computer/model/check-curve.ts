import { LEFT_AFTER_MS, type CurvePoint } from '@/widgets/work-monitor';

/** The drawing of a check's cores, in a box of this size that is stretched to its place. */
export const CURVE = { width: 1000, height: 100 };
/** The line never touches the upper edge, where the words stand. */
const ROOM_OVER = 1.45;
const LEAST_TOP = 1;

/** One scale for all that are shown, so that one of more cores stands higher. */
export const topOf = (curves: readonly (readonly CurvePoint[])[]): number => Math.max(LEAST_TOP, ...curves.flat().map(({ cores }) => cores)) * ROOM_OVER;

/** Of the width; a narrower stretch is a hair that tells nothing. */
const LEAST_SHARE = 0.01;

interface Drawn {
  stretches: { line: string; ground: string }[];
  /** What nobody read between them, each from and to in percent of the width. */
  gaps: { from: number; to: number }[];
}

/** From `fromMs` to `toMs`, a line for each stretch that was read and the ground under it. O(points). */
export function curvePaths(curve: readonly CurvePoint[], { fromMs, toMs }: { fromMs: number; toMs: number }, top: number): Drawn {
  const all: CurvePoint[][] = [];
  for (const point of curve) {
    // While it waited it used nothing of its own.
    if (point.atMs < fromMs) continue;
    const last = all.at(-1);
    if (last && point.atMs - last.at(-1)!.atMs <= LEFT_AFTER_MS) last.push(point);
    else all.push([point]);
  }
  const x = (atMs: number) => Math.min(CURVE.width, Math.max(0, (CURVE.width * (atMs - fromMs)) / Math.max(1, toMs - fromMs)));
  const y = (cores: number) => CURVE.height - 1 - ((CURVE.height - 1) * cores) / top;
  const stretches = all.filter((points) => points.length > 1 && points.at(-1)!.atMs - points[0]!.atMs >= LEAST_SHARE * (toMs - fromMs));
  const edges = [fromMs, ...stretches.flatMap((points) => [points[0]!.atMs, points.at(-1)!.atMs]), toMs];
  const gaps = edges.flatMap((atMs, index) => (index % 2 === 1 || edges[index + 1]! - atMs <= LEFT_AFTER_MS ? [] : [{ from: x(atMs) / (CURVE.width / 100), to: x(edges[index + 1]!) / (CURVE.width / 100) }]));
  return { gaps, stretches: stretches.map((points) => {
    const line = points.map(({ atMs, cores }, index) => `${index === 0 ? 'M' : 'L'}${x(atMs).toFixed(1)} ${y(cores).toFixed(1)}`).join('');
    return { line, ground: `${line}L${x(points.at(-1)!.atMs).toFixed(1)} ${CURVE.height}L${x(points[0]!.atMs).toFixed(1)} ${CURVE.height}Z` };
  }) };
}
