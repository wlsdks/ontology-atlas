import { codedFailure, failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { DialModel } from "../../../dial/dial-shapes";
import type { MapModelSource } from "../../../model/map-model";
import { extractRealmSubtree } from "../../../model/realm/realm";
import { awaitStep, type LayoutSteps } from "../lifecycle/run-steps-sliced";
import type { TopologyWorld } from "../topology-world";

const OUTDATED = "outdated";

interface Waiting {
  /** `outdated` when the folder moved past the concepts asked about. */
  answer: Promise<"read" | typeof OUTDATED>;
  /** Resolves when asking again gives something new; never for a world that is replaced first. */
  changed: Promise<void>;
}

type Asked = { model: DialModel | null } | Waiting;

const askedByWorld = new WeakMap<TopologyWorld, Map<string, Asked>>();
const untilPatched = new WeakMap<TopologyWorld, Set<() => void>>();

/** Says that `world` took newer lists of the same concepts where it stands, so it is asked about as those. */
export function tellWorldPatched(world: TopologyWorld): void {
  const waiting = untilPatched.get(world);
  untilPatched.delete(world);
  for (const told of waiting ?? []) told();
}

function whenWorldPatched(world: TopologyWorld): Promise<void> {
  return new Promise((resolve) => {
    untilPatched.set(world, (untilPatched.get(world) ?? new Set()).add(resolve));
  });
}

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
 * once for a world, and again when the folder moved past what was asked: of this world once it took
 * a save's marks, or of the next one, which asks itself (`withOpenBranch`).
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
  const { about } = world.dial.model;
  const answer = source(about.graph.nodes, about.graph.edges, [...memberIds]);
  if (!(answer instanceof Promise)) return settle(answer);
  const read = (model: DialModel | null) => {
    settle(model);
    return "read" as const;
  };
  const said = answer.then(read, (error: unknown) => (failureCodeOf(error) === OUTDATED ? OUTDATED : read(null)));
  const changed = said.then(async (how) => {
    if (how === "read") return;
    // Asked of the same lists again, it would be refused again at once.
    if (world.dial?.model.about.graph === about.graph) await whenWorldPatched(world);
    asked.delete(rootId);
  });
  const waiting: Waiting = { answer: said, changed };
  asked.set(rootId, waiting);
  return waiting;
}

/**
 * A world's steps, ended once the open branch's model can be read too, so the swap draws both at
 * once. A branch the folder moved past ends the build as an outdated layout does.
 */
export function* withOpenBranch(steps: LayoutSteps<TopologyWorld>, openRoot: () => string | null, source: MapModelSource): LayoutSteps<TopologyWorld> {
  const world = yield* steps;
  const rootId = openRoot();
  const asked = rootId === null ? null : branchModel(world, rootId, source);
  if (asked && "answer" in asked && (yield* awaitStep(asked.answer)) === OUTDATED) throw codedFailure(OUTDATED);
  return world;
}

/** Every branch model kept for `world`, which a new name is written into as into the world's own. */
export function keptBranchModels(world: TopologyWorld): DialModel[] {
  return [...(askedByWorld.get(world)?.values() ?? [])].flatMap((asked) => ("model" in asked && asked.model ? [asked.model] : []));
}
