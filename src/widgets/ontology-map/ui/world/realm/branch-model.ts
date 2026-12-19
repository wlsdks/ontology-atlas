import { codedFailure, failureCodeOf } from "@/shared/lib/failures/failure-code";
import { decodeDialReply, decodeRingsReply, writeBranchRingsPart, writeDialPart } from "@/shared/lib/open-vault/view-layout/branch-layout-wire";
import { answeredMapModel } from "@/shared/lib/open-vault/view-layout/map-model-client";
import { branchScene } from "../../../dial/branches/layout";
import type { DialModel, DialScene, DialTokens, Point } from "../../../dial/dial-shapes";
import { readRadialReply, ringSettings, type RadialLayoutSource } from "../../../model/layout/layout";
import { dialModelOf } from "../../../model/map-model";
import { extractRealmSubtree, type RealmSubtree } from "../../../model/realm/realm";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { awaitStep, type LayoutSteps } from "../lifecycle/run-steps-sliced";
import type { TopologyWorld } from "../topology-world";
import { scopedTreePositions } from "./scoped-branches";

const OUTDATED = "outdated";

/** What a branch is drawn from: where its concepts stand, and the dial they stand on where it holds a domain. */
export interface BranchDrawing {
  places: ReadonlyMap<string, Point>;
  dial: { model: DialModel; scene: DialScene } | null;
}

/** How an open branch is drawn: flat, as a dial or a tree; else on rings by depth, which Neural stands on. */
export interface BranchLook {
  flat: boolean;
  dial: Pick<DialTokens, "pitch" | "orphanPitch" | "spiralC" | "spiralK0">;
  map: OntologyMapTokens;
}

interface Waiting {
  /** `outdated` when the folder moved past the concepts asked about. */
  answer: Promise<"read" | typeof OUTDATED>;
  /** Resolves when asking again gives something new; never for a world that is replaced first. */
  changed: Promise<void>;
}

type Asked = { drawing: BranchDrawing } | Waiting;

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
export function branchOf(world: TopologyWorld, rootId: string): RealmSubtree {
  const children = new Map<string, string[]>();
  for (const edge of world.edges) {
    if (edge.kind !== "contains") continue;
    const list = children.get(edge.sourceId);
    if (list) list.push(edge.targetId);
    else children.set(edge.sourceId, [edge.targetId]);
  }
  return extractRealmSubtree(rootId, children);
}

/** The branch's dial and its model in one answer, so one wait opens it. */
function askForDial(world: TopologyWorld, { memberIds }: RealmSubtree, look: BranchLook, source: RadialLayoutSource): Promise<BranchDrawing> | BranchDrawing {
  const { graph, places } = world.dial!.model.about;
  const only = [...memberIds];
  const read = (bytes: Uint8Array): BranchDrawing => {
    const reply = readRadialReply(bytes, (body) => decodeDialReply(body, graph.nodes.map((node) => node.id)));
    const model = dialModelOf(answeredMapModel(graph, places, reply.model), only);
    const scene = branchScene(reply, model, look.dial);
    return { places: scene.positions, dial: { model, scene } };
  };
  const answer = source(graph, only, () => writeDialPart(look.dial));
  return answer instanceof Promise ? answer.then(read) : read(answer);
}

/** The branch on rings by depth. Its concepts come with the request, so no save outdates it. */
function askForRings(world: TopologyWorld, { memberIds, depthById, parentById }: RealmSubtree, look: BranchLook, source: RadialLayoutSource): Promise<BranchDrawing> | BranchDrawing {
  const ids = [...memberIds];
  const nodes = ids.map((id) => ({ id, label: "", kind: world.nodeById.get(id)!.kind }));
  const members = ids.map((id) => ({ id, parent: parentById.get(id) ?? null, depth: depthById.get(id)! }));
  const { realmFillRadius1, realmFillRadius2, realmFillRadius3 } = look.map;
  const read = (bytes: Uint8Array): BranchDrawing => {
    const places = readRadialReply(bytes, decodeRingsReply);
    return { places: new Map(ids.map((id, at) => [id, places[at]!])), dial: null };
  };
  const answer = source({ nodes, edges: [] }, null, (places) =>
    writeBranchRingsPart(places, { ...ringSettings(look.map), fill: [realmFillRadius1, realmFillRadius2, realmFillRadius3], members }));
  return answer instanceof Promise ? answer.then(read) : read(answer);
}

/**
 * What the branch under `rootId` is drawn from, or the promise that it can be read. A flat branch
 * without a domain is a tree, as is one Rust gave no answer about. Asked once for a world and a look,
 * and again when the folder moved past what was asked: of this world once it took a save's marks, or
 * of the next one, which asks itself (`withOpenBranch`).
 */
export function branchDrawing(world: TopologyWorld, rootId: string, look: BranchLook, source: RadialLayoutSource): Asked {
  let asked = askedByWorld.get(world);
  if (!asked) askedByWorld.set(world, (asked = new Map()));
  const key = `${look.flat ? "flat" : "rings"}:${rootId}`;
  const hit = asked.get(key);
  if (hit) return hit;
  const settle = (drawing: BranchDrawing): { drawing: BranchDrawing } => {
    const settled = { drawing };
    asked.set(key, settled);
    return settled;
  };
  const branch = branchOf(world, rootId);
  const tree = (): BranchDrawing => ({ places: scopedTreePositions(rootId, branch.memberIds, branch.depthById, look.dial.pitch), dial: null });
  if (!world.nodeById.has(rootId)) return settle(tree());
  const held = look.flat ? (world.dial?.model.about.graph ?? null) : null;
  if (look.flat && (!held || !world.nodes.some((node) => node.kind === "domain" && branch.memberIds.has(node.id)))) return settle(tree());
  const answer = (look.flat ? askForDial : askForRings)(world, branch, look, source);
  if (!(answer instanceof Promise)) return settle(answer);
  const read = (drawing: BranchDrawing) => {
    settle(drawing);
    return "read" as const;
  };
  const said = answer.then(read, (error: unknown) => (failureCodeOf(error) === OUTDATED ? OUTDATED : read(tree())));
  const changed = said.then(async (how) => {
    if (how === "read") return;
    // Asked of the same lists again, it would be refused again at once.
    if (world.dial?.model.about.graph === held) await whenWorldPatched(world);
    asked.delete(key);
  });
  const waiting: Waiting = { answer: said, changed };
  asked.set(key, waiting);
  return waiting;
}

/** The branch open over the world being built, and how it is drawn. */
export interface OpenBranch {
  rootId: string;
  look: BranchLook;
}

/**
 * A world's steps, ended once what the open branch is drawn from can be read too, so the swap draws
 * both at once. A branch the folder moved past ends the build as an outdated layout does.
 */
export function* withOpenBranch(steps: LayoutSteps<TopologyWorld>, openBranch: () => OpenBranch | null, source: RadialLayoutSource): LayoutSteps<TopologyWorld> {
  const world = yield* steps;
  const open = openBranch();
  const asked = open && branchDrawing(world, open.rootId, open.look, source);
  if (asked && "answer" in asked && (yield* awaitStep(asked.answer)) === OUTDATED) throw codedFailure(OUTDATED);
  return world;
}

/** Every branch model kept for `world`, which a new name is written into as into the world's own. */
export function keptBranchModels(world: TopologyWorld): DialModel[] {
  return [...(askedByWorld.get(world)?.values() ?? [])].flatMap((asked) => ("drawing" in asked && asked.drawing.dial ? [asked.drawing.dial.model] : []));
}
