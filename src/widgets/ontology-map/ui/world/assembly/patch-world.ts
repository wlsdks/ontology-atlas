/**
 * Writes what a save changed into the world already drawn, when the change moves nothing: a
 * capability's or element's name, a concept's flags and count, a relation's evidence. Positions, camera,
 * selection and a node in the hand stay as they are, since the world object stays.
 *
 * The world built from the same graph must be equal to the patched one (`patch-world.test.ts`), so
 * every field this file does not name sends the save the full way, a field added later included.
 */
import type { DialModel, DialWorld } from "../../../dial/dial-shapes";
import { forgetMeasuredNames } from "../../../flat-graph/frame/plan";
import { forgetAdmittedNames } from "../../../flat-graph/names";
import type { OntologyMapEdge, OntologyMapNode } from "../../OntologyMap";
import { keptBranchModels, tellWorldPatched } from "../realm/branch-model";
import type { TopologyWorld } from "../topology-world";

interface MapGraph {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
}

export interface WorldPatch {
  /** Places in the node list whose record changed; `renamed` when one of them changed its name. */
  nodes: readonly number[];
  edges: readonly number[];
  renamed: boolean;
}

const NODE_FIELDS_PATCHED: ReadonlySet<string> = new Set<keyof OntologyMapNode>(["label", "createdBy", "recentlyUpdated", "stale", "descendantCount"]);
const EDGE_FIELDS_PATCHED: ReadonlySet<string> = new Set<keyof OntologyMapEdge>(["evidenceCount", "declaredBySlug", "relationQuality"]);

/** Whether `a` and `b` agree on every field outside `patched`. O(fields). */
function sameBeside(a: object, b: object, patched: ReadonlySet<string>): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (!patched.has(key) && !Object.is(left[key], right[key])) return false;
  }
  return true;
}

/**
 * Whether a name can change without the picture being laid out again. The Flat layout keeps room for
 * the project's and the domains' title blocks and for no other name; a world without a domain
 * measures none.
 */
function nameMovesNothing(world: TopologyWorld, node: OntologyMapNode): boolean {
  return !world.dial || (node.kind !== "project" && node.kind !== "domain");
}

/** The changed places of two lists of one length, or null when one of them differs beside `patched`. O(items) pointer reads. */
function changedPlaces(drawn: readonly object[], next: readonly object[], patched: ReadonlySet<string>): number[] | null {
  if (drawn.length !== next.length) return null;
  const places: number[] = [];
  for (let at = 0; at < next.length; at += 1) {
    if (drawn[at] === next[at]) continue;
    if (!sameBeside(drawn[at]!, next[at]!, patched)) return null;
    places.push(at);
  }
  return places;
}

/** What turns `world`, drawn from `drawn`, into the world of `next`, or null when it must be built whole. */
export function planWorldPatch(world: TopologyWorld, drawn: MapGraph, next: MapGraph): WorldPatch | null {
  if (world.nodes.length !== next.nodes.length || world.edges.length !== next.edges.length) return null;
  const nodes = changedPlaces(drawn.nodes, next.nodes, NODE_FIELDS_PATCHED);
  const edges = nodes && changedPlaces(drawn.edges, next.edges, EDGE_FIELDS_PATCHED);
  if (!nodes || !edges) return null;
  let renamed = false;
  for (const at of nodes) {
    if (drawn.nodes[at]!.label === next.nodes[at]!.label) continue;
    if (!nameMovesNothing(world, next.nodes[at]!)) return null;
    renamed = true;
  }
  return { nodes, edges, renamed };
}

/**
 * Whether `next` differs from `built` in flags and counts alone, so the world being built from
 * `built` is the world of `next` once it is patched. A new name is left to `planWorldPatch`, which
 * needs the world to judge it. O(items) pointer reads.
 */
export function differsInMarksOnly(built: MapGraph, next: MapGraph): boolean {
  const nodes = changedPlaces(built.nodes, next.nodes, NODE_FIELDS_PATCHED);
  return nodes !== null && nodes.every((at) => built.nodes[at]!.label === next.nodes[at]!.label)
    && changedPlaces(built.edges, next.edges, EDGE_FIELDS_PATCHED) !== null;
}

/** Drops what the Flat frame remembers by name: which names it admitted on which side, and their widths. */
export function forgetDrawnNames(world: TopologyWorld): void {
  for (const model of keptBranchModels(world)) forgetMeasuredNames(model);
  const graph = world.dial?.scene.graph;
  if (!world.dial || !graph) return;
  forgetAdmittedNames(graph);
  forgetMeasuredNames(world.dial.model);
}

function renameInModels(models: Iterable<DialModel>, id: string, label: string): void {
  for (const model of models) {
    const concept = model.capabilityById.get(id) ?? model.domainById.get(id);
    if (concept) concept.label = label;
    if (model.projectId === id) model.projectLabel = label;
    const project = model.projects.find((one) => one.id === id);
    if (project) project.label = label;
  }
}

/** The models `world` is drawn and scoped from, each once. */
function modelsOf(world: TopologyWorld, scopeDial?: DialWorld | null): Set<DialModel> {
  return new Set([world.dial, scopeDial].flatMap((dial) => (dial ? [dial.model] : [])).concat(keptBranchModels(world)));
}

/**
 * Writes `patch` of `next` into `world` and its dial model, which is asked about as `next` from now
 * on. O(changed), and the dropped name caches.
 */
export function applyWorldPatch(world: TopologyWorld, next: MapGraph, patch: WorldPatch): void {
  const models = patch.renamed ? modelsOf(world) : [];
  if (world.dial) world.dial.model.about = { ...world.dial.model.about, graph: next };
  for (const at of patch.nodes) {
    const from = next.nodes[at]!;
    const node = world.nodes[at]!;
    if (node.label !== from.label) renameInModels(models, node.id, from.label);
    node.label = from.label;
    node.createdBy = from.createdBy;
    node.fresh = from.recentlyUpdated;
    node.stale = from.stale ?? false;
    node.count = from.descendantCount;
  }
  for (const at of patch.edges) {
    const from = next.edges[at]!;
    const edge = world.edges[at]!;
    edge.evidenceCount = from.evidenceCount;
    edge.declaredBySlug = from.declaredBySlug ?? null;
  }
  if (patch.renamed) forgetDrawnNames(world);
  tellWorldPatched(world);
}

/**
 * Gives every concept of a world that stays on screen (its next world waits for the hand, or was
 * refused) the name it has in `next`, also in `scopeDial`, the open branch's own dial. A title may
 * crowd its neighbours until the next world lands; an old name would be wrong. Returns the drawn
 * list with those names, or null when no name changed. O(concepts).
 */
export function carryNames(
  world: TopologyWorld,
  scopeDial: DialWorld | null | undefined,
  drawn: readonly OntologyMapNode[],
  next: readonly OntologyMapNode[],
): readonly OntologyMapNode[] | null {
  const models = modelsOf(world, scopeDial);
  const nextById = new Map(next.map((node) => [node.id, node] as const));
  let renamed = false;
  const named = drawn.map((was) => {
    const now = nextById.get(was.id);
    const node = world.nodeById.get(was.id);
    if (!now || !node || now.label === was.label) return was;
    renamed = true;
    node.label = now.label;
    renameInModels(models, was.id, now.label);
    return { ...was, label: now.label };
  });
  if (!renamed) return null;
  forgetDrawnNames(world);
  return named;
}
