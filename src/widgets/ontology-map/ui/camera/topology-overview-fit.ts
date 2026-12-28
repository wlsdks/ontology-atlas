import { measureEdgeFitObstacle, measureTalkReach } from "../../interaction/free-area";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { computeRevealedBounds } from "../world/framing/world-bounds";
import { type TopologyWorld } from "../world/topology-world";

export function overviewBoundsFor(
  fit: "spine" | "full",
  world: TopologyWorld,
  tokens: OntologyMapTokens,
  expandedParents: ReadonlySet<string>,
  clustered: ReadonlySet<string> | null) {
  if (fit === "full") return world.dial?.namedExtent ?? world.bounds;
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
