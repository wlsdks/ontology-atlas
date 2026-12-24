import { createHomeSpring, type HomeSpringState } from "../../../model/layout/relayout-home";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { recomputeWorldGeometry } from "../geometry/world-geometry";
import { type TopologyWorld } from "../topology-world";

export interface RevealHomeResult {
  world: TopologyWorld;
  springs: Map<string, HomeSpringState>;
}

/**
 * Creates the bootstrap reveal's mutable runtime world without changing the
 * world passed in. The rAF loop owns the returned world from this point onward;
 * callers holding the old world can still safely finish their frame.
 */
export function prepareRevealHome(
  world: TopologyWorld,
  tokens: OntologyMapTokens,
  origin: { x: number; y: number },
): RevealHomeResult {
  const nodes = world.nodes.map((node) => ({
    ...node,
    x: node.kind === "project" ? node.x : origin.x,
    y: node.kind === "project" ? node.y : origin.y,
  }));
  const nextWorld: TopologyWorld = {
    ...world,
    nodes,
    nodeById: new Map(nodes.map((node) => [node.id, node])),
    edges: world.edges.map((edge) => ({ ...edge })),
    bounds: { ...world.bounds },
    spineBounds: { ...world.spineBounds },
  };
  recomputeWorldGeometry(nextWorld, tokens);

  return {
    world: nextWorld,
    springs: new Map(nodes.map((node) => [node.id, createHomeSpring(node.x, node.y)])),
  };
}
