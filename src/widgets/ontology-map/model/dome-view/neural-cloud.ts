import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import type { MapAnswered } from '@/shared/lib/open-vault/view-layout/map-model-client';
import type { MapGraph } from '@/shared/lib/open-vault/view-layout/map-graph';
import { conceptPlaces } from '@/shared/lib/open-vault/view-layout/map-wire';
import type { NeuralLayoutReply } from '@/shared/lib/open-vault/view-layout/neural-layout-wire';
import { askNeuralLayout, OUTDATED_LAYOUT } from '@/shared/lib/open-vault/view-layout/view-layout-client';

import type { DomeCoord, DomeViewKind } from './dome-shapes';
import type { NeuralGraph } from './neural/neural-graph';

/** What the cloud is laid out from, as the map's world holds it. */
export interface CloudInputs {
  nodes: readonly { id: string; label: string; kind: DomeViewKind; parentId: string | null }[];
  edges: readonly { sourceId: string; targetId: string; relationType: string }[];
}

/** A world the map draws: its dial names the folder Rust holds, when it has one. */
export interface CloudWorld extends CloudInputs {
  dial?: { model: { about: MapAnswered } } | null;
}

/** A cloud ready to draw: where each concept stands, and the clusters and counts Neural paints with. */
export interface NeuralCloud {
  coords: Map<string, DomeCoord>;
  graph: NeuralGraph;
}

/** Whether two worlds have one cloud: the same concepts and relations, wherever each is drawn. O(n + e). */
export function sameCloudInputs(a: CloudInputs, b: CloudInputs): boolean {
  return (
    a.nodes.length === b.nodes.length &&
    a.edges.length === b.edges.length &&
    a.nodes.every(({ id, kind, parentId }, at) => {
      const other = b.nodes[at]!;
      return id === other.id && kind === other.kind && parentId === other.parentId;
    }) &&
    a.edges.every(({ sourceId, targetId, relationType }, at) => {
      const other = b.edges[at]!;
      return sourceId === other.sourceId && targetId === other.targetId && relationType === other.relationType;
    })
  );
}

/** The cloud a reply describes, by the ids it was asked with. O(concepts). */
export function readNeuralCloud(nodes: readonly { id: string }[], reply: NeuralLayoutReply): NeuralCloud {
  const { xs, ys, zs, clusters, dependencies, domains } = reply;
  const coords = new Map<string, DomeCoord>();
  const clusterOf = new Map<string, string>();
  const dependencyCount = new Map<string, number>();
  nodes.forEach(({ id }, at) => {
    coords.set(id, { px: xs[at]!, py: ys[at]!, pz: zs[at]! });
    if (clusters[at]! >= 0) clusterOf.set(id, nodes[clusters[at]!]!.id);
    if (dependencies[at]! > 0) dependencyCount.set(id, dependencies[at]!);
  });
  return { coords, graph: { clusterOf, dependencyCount, domainIds: Array.from(domains, (place) => nodes[place]!.id) } };
}

/** A world's own graph, for a request that carries it. O(n + e). */
function graphOf(world: CloudInputs): MapGraph {
  return {
    nodes: world.nodes.map(({ id, label, kind }) => ({ id, label, kind })),
    edges: world.edges.map(({ sourceId, targetId, relationType }) => ({ source: sourceId, target: targetId, relationType })),
  };
}

/** The world last asked about, and the object its askings share. */
let lastAsked: { inputs: CloudInputs; picture: object } | null = null;

/**
 * One object for every world with the same cloud, so a layout kept for it answers the map opened
 * again. The model's own (`MapAnswered.picture`) would not do: it stays the same when a concept gains
 * a second parent, which moves the cloud.
 */
function pictureOf({ nodes, edges }: CloudInputs): object {
  if (lastAsked && sameCloudInputs(lastAsked.inputs, { nodes, edges })) return lastAsked.picture;
  lastAsked = { inputs: { nodes, edges }, picture: {} };
  return lastAsked.picture;
}

/**
 * The cloud Rust lays out for `world`. A folder that moved on while it was asked is asked about
 * once more with the world's own graph, while `isWanted` says the world is still the one to draw.
 * Rejects as `askNeuralLayout` does.
 */
export async function askNeuralCloud(world: CloudWorld, isWanted: () => boolean): Promise<NeuralCloud> {
  const picture = pictureOf(world);
  const carried = (): MapAnswered => {
    const graph = graphOf(world);
    return { graph, places: conceptPlaces(graph.nodes), picture };
  };
  const ask = async (about: MapAnswered) => readNeuralCloud(about.graph.nodes, await askNeuralLayout(about, null));
  const drawn = world.dial?.model.about;
  const named = drawn?.graph.nodes.length === world.nodes.length && world.nodes.every(({ id }, at) => drawn.graph.nodes[at]!.id === id);
  if (!drawn || !named) return ask(carried());
  try {
    return await ask({ ...drawn, picture });
  } catch (error) {
    if (failureCodeOf(error) !== OUTDATED_LAYOUT || !isWanted()) throw error;
    return ask(carried());
  }
}
