import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { DialModel } from "../../../dial/dial-shapes";
import type { MapModelSource } from "../../../model/map-model";
import { extractRealmSubtree } from "../../../model/realm/realm";
import { awaitStep, type LayoutSteps } from "../lifecycle/run-steps-sliced";
import type { TopologyWorld } from "../topology-world";

type Asked = { model: DialModel | null } | { answer: Promise<void> };

const NEVER = new Promise<never>(() => {});
const askedByWorld = new WeakMap<TopologyWorld, Map<string, Asked>>();

/** The concepts under `rootId`, itself among them: every `contains` relation is walked, so a concept of several parents comes along. O(edges). */
export function branchOf(world: TopologyWorld, rootId: string): ReturnType<typeof extractRealmSubtree> {
  const children = new Map<string, string[]>();
  for (const edge of world.edges) {
    if (edge.kind !== "contains") continue;
    const list = children.get(edge.sourceId);
    if (list) list.push(edge.targetId);
    else children.set(edge.sourceId, [edge.targetId]);
  }
  return extractRealmSubtree(rootId, children);
}

/**
 * The model of what the branch under `rootId` holds, or the promise that it can be read: `null` for
 * a branch without a domain, which is drawn as a tree, and for one Rust gave no answer about. Asked
 * once for a world. A world the folder has moved past is never answered about: the branch opens with
 * the next world, which asks itself (`withOpenBranch`).
 */
export function branchModel(world: TopologyWorld, rootId: string, source: MapModelSource): Asked {
  let asked = askedByWorld.get(world);
  if (!asked) askedByWorld.set(world, (asked = new Map()));
  const hit = asked.get(rootId);
  if (hit) return hit;
  const settle = (model: DialModel | null): { model: DialModel | null } => {
    const settled = { model };
    asked.set(rootId, settled);
    return settled;
  };
  const memberIds = world.dial && world.nodeById.has(rootId) ? branchOf(world, rootId).memberIds : null;
  if (!world.dial || !memberIds || !world.nodes.some((node) => node.kind === "domain" && memberIds.has(node.id))) return settle(null);
  const { nodes, edges } = world.dial.model.about.graph;
  const answer = source(nodes, edges, [...memberIds]);
  if (!(answer instanceof Promise)) return settle(answer);
  const waiting = { answer: answer.then(settle, (error: unknown) => (failureCodeOf(error) === "outdated" ? NEVER : settle(null))).then(() => undefined) };
  asked.set(rootId, waiting);
  return waiting;
}

/** A world's steps, ended once the open branch's model can be read too, so the swap draws both at once. */
export function* withOpenBranch(steps: LayoutSteps<TopologyWorld>, openRoot: () => string | null, source: MapModelSource): LayoutSteps<TopologyWorld> {
  const world = yield* steps;
  const rootId = openRoot();
  const asked = rootId === null ? null : branchModel(world, rootId, source);
  if (asked && "answer" in asked) yield* awaitStep(asked.answer);
  return world;
}

/** Every branch model kept for `world`, which a new name is written into as into the world's own. */
export function keptBranchModels(world: TopologyWorld): DialModel[] {
  return [...(askedByWorld.get(world)?.values() ?? [])].flatMap((asked) => ("model" in asked && asked.model ? [asked.model] : []));
}
