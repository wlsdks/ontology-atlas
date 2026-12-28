import { measureEdgeFitObstacle, measureTalkReach } from "../../interaction/free-area";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { computeRevealedBounds } from "../world/framing/world-bounds";
import { type TopologyWorld } from "../world/topology-world";

/**
 * What the overview camera fits: the project, domain and hub concepts, every concept, or every concept
 * with `around` near the middle of the area.
 */
export type OverviewFit = "spine" | "full" | { readonly around: string };

/** How far from an edge of the fitted area the concept a map is about may stand, as a share of it: 0.5 is its very middle. */
const LEAST_SHARE_BEFORE = 0.4;

/** `min` to `max`, widened on the side `at` stands too near. */
function holdingInMiddle(min: number, max: number, at: number): [min: number, max: number] {
  const most = (1 - LEAST_SHARE_BEFORE) / LEAST_SHARE_BEFORE;
  return [Math.min(min, at - (max - at) / most), Math.max(max, at + (at - min) / most)];
}

export function overviewBoundsFor(
  fit: OverviewFit,
  world: TopologyWorld,
  tokens: OntologyMapTokens,
  expandedParents: ReadonlySet<string>,
  clustered: ReadonlySet<string> | null) {
  if (typeof fit === "object") {
    const about = world.nodeById.get(fit.around);
    if (!about) return world.bounds;
    const [minX, maxX] = holdingInMiddle(world.bounds.minX, world.bounds.maxX, about.x);
    const [minY, maxY] = holdingInMiddle(world.bounds.minY, world.bounds.maxY, about.y);
    return { minX, minY, maxX, maxY };
  }
  if (fit === "full") return world.bounds;
  return world.dial ? { ...world.dial.scene.extent } : computeRevealedBounds(world, tokens, expandedParents, clustered);
}

export function overviewFitTokens<T extends { cameraScaleMin: number; }>(
  tokens: T): T {
    return tokens;
}

/**
 * The overview's tokens as a fit with no concept's panel open measures them: the right side takes the
 * token, the rail's reach and the talk panel's, since the concept's panel stays on screen while it folds
 * and unfolds.
 */
export function foldedPanelTokens<T extends { safeInsetRight: number }>(tokens: { safeInsetRight: number }, measured: T, canvas: HTMLCanvasElement | null) {
  const talk = canvas ? measureTalkReach(canvas) : 0;
  const rail = canvas ? measureEdgeFitObstacle(canvas, "right")?.reach ?? 0 : 0;
  return { ...measured, safeInsetRight: Math.max(tokens.safeInsetRight, talk), obstacleInsetRight: Math.max(rail, talk) };
}
