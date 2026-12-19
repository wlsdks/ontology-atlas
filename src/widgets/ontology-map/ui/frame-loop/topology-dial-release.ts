import { createForceSimulation, type ForceSimulation } from "../../interaction/drag-relaxation/force-simulation";
import { createHomeSpring, type HomeSpringState } from "../../model/layout/relayout-home";
import type { TopologyWorld } from "../world/topology-world";

type Point = { x: number; y: number };

export interface DialReleaseHoming {
  springs: Map<string, HomeSpringState>;
  override: Map<string, Point>;
}

/**
 * The map's simulation with each concept at its place in `places`, or where the map draws it. One that
 * exists is seeded again instead of made anew, because a release happens inside a frame.
 */
export function simulationAt(
  sim: ForceSimulation | null,
  world: Pick<TopologyWorld, "nodes" | "edges">,
  places: ReadonlyMap<string, Point> | null,
): ForceSimulation {
  const seeds = world.nodes.map((n) => {
    const place = places?.get(n.id) ?? n;
    return { id: n.id, x: place.x, y: place.y };
  });
  if (sim === null) return createForceSimulation(seeds, world.edges.map((e) => ({ source: e.sourceId, target: e.targetId })));
  sim.reseed(seeds);
  return sim;
}

export function dialReleaseHoming(
  world: Pick<TopologyWorld, "nodes">,
  slots: ReadonlyMap<string, Point>,
  springs: ReadonlyMap<string, HomeSpringState>,
  override: ReadonlyMap<string, Point> | null,
): DialReleaseHoming {
  const nextSprings = new Map(springs);
  const nextOverride = new Map(override ?? []);
  for (const n of world.nodes) {
    const slot = slots.get(n.id);
    if (!slot || Math.hypot(n.x - slot.x, n.y - slot.y) <= 0.5) continue;
    nextSprings.set(n.id, createHomeSpring(n.x, n.y));
    nextOverride.set(n.id, slot);
  }
  return { springs: nextSprings, override: nextOverride };
}
