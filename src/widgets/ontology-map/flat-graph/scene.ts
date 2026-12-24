import type { DialPlacementState } from "../dial/placement";
import { isProject } from "../dial/dial-model";
import type { Box, DialCluster, DialItem, DialModel, DialScene, Point } from "../dial/dial-shapes";
import { byId } from "./id-order";
import { directItemId, type FittedLayout, type FittedScales, type FlatGraphLayout, type FlatGraphLayoutTokens, type FlatGraphMemory, type RememberedPins } from "./flat-graph-shapes";

let remembered: (FlatGraphMemory & { fittedAt: FittedScales | null; orphans: ReadonlySet<string> }) | null = null;
let rememberedFolder: string | null = null;

/**
 * A different folder forgets the session's positions, so one folder never pins another.
 */
export function claimFlatGraphFolder(folder: string): void {
  if (rememberedFolder !== folder) remembered = null;
  rememberedFolder = folder;
}

/** Lets every place of this session go, so the next layout is the one the folder opens to. */
export function forgetFlatGraphPlaces(): void {
  remembered = null;
}

/** Whether `folder` is the one remembered; a map not told its folder yet (`null`) still shows the last one named. */
const isRemembered = (folder: string | null) => folder === null || folder === rememberedFolder;

function domainSignature(model: DialModel, domainId: string): string {
  const d = model.domainById.get(domainId)!;
  const caps = d.capabilityIds.toSorted(byId).map((id) => `${id}(${(model.capabilityById.get(id)?.elementIds ?? []).toSorted(byId).join(",")})`);
  return `${caps.join(";")}|${d.directElementIds.toSorted(byId).join(",")}`;
}

/** The items the layout places in a domain: its capabilities, and one for its elements outside any. */
function* itemsOf(model: DialModel, domainId: string): Generator<string> {
  const d = model.domainById.get(domainId)!;
  yield* d.capabilityIds;
  if (d.directElementIds.length > 0) yield directItemId(domainId);
}

/** The elements that fan round an item. */
const fanOf = (model: DialModel, itemId: string, domainId: string): readonly string[] =>
  itemId === directItemId(domainId) ? model.domainById.get(domainId)!.directElementIds : (model.capabilityById.get(itemId)?.elementIds ?? []);

/** Every id the layout places. */
function* conceptsOf(model: DialModel): Generator<string> {
  for (const { id } of model.projects) yield id;
  yield* model.orphanIds;
  for (const { id } of model.domains) {
    yield id;
    for (const item of itemsOf(model, id)) {
      yield item;
      yield* fanOf(model, item, id);
    }
  }
}

/**
 * Where the concepts no longer on the map last stood, so one that comes back, as an undone removal
 * does, finds its place again until the folder is opened anew. The latest `GONE_MOST`. O(positions).
 */
const GONE_MOST = 4000;
function placesOfTheGone(before: FlatGraphMemory | null, face: string, now: ReadonlyMap<string, Point>): ReadonlyMap<string, Point> {
  if (before === null || before.face !== face) return new Map();
  const left = [...before.positions].filter(([id]) => !now.has(id));
  if (left.length === 0 && ![...before.gone.keys()].some((id) => now.has(id))) return before.gone;
  return new Map([...before.gone].filter(([id]) => !now.has(id)).concat(left).slice(-GONE_MOST));
}

/** The project a domain stands in the ground of: a folder's only project has them all. */
const projectOf = (model: DialModel, domainId: string): string | undefined =>
  model.projects.length > 1 ? model.projectOf.get(domainId) : model.projectId ?? undefined;

/**
 * Each project's remembered place. The first one that took over domains of a project now gone, as a new
 * id does, stands where that one stood. One that stood with no domain and now lists some written before
 * its list has none: its mark goes to them, as a new project's does. O(projects + domains).
 */
function projectPlaces(model: DialModel, memory: FlatGraphMemory): Map<string, Point> {
  const places = new Map<string, Point>();
  const taken = new Set(model.projects.map(({ id }) => id));
  const settled = new Set(memory.projectByDomain.values());
  for (const { id, domainIds } of model.projects) {
    const before = memory.positions.has(id) ? id : domainIds.map((d) => memory.projectByDomain.get(d)).find((was) => was !== undefined && !taken.has(was));
    const at = before === undefined ? undefined : memory.positions.get(before);
    if (!at) continue;
    taken.add(before!);
    if (!settled.has(before!) && domainIds.some((d) => memory.awaitingProject.has(d))) continue;
    places.set(id, at);
  }
  return places;
}

/**
 * The main project the open map already chose, held while the folder still has it, so a saved concept
 * that makes another project the fullest changes neither the main one nor whether lines to the domains
 * rest. Another choice is made as the folder is opened, or when that project goes; which lines rest is
 * read again whenever a project comes or goes. O(projects).
 */
export function holdMainProject(folder: string | null, model: DialModel): DialModel {
  const memory = remembered;
  if (memory === null || !isRemembered(folder) || model.projects.length < 2) return model;
  const main = model.projects.find(({ id }) => id === memory.mainProjectId);
  if (!main) return model;
  const same = memory.projects.size === model.projects.length && model.projects.every(({ id }) => memory.projects.has(id));
  const firstLeads = same ? memory.firstLeads : model.firstLeads;
  if (main.id === model.projectId && firstLeads === model.firstLeads) return model;
  return { ...model, projectId: main.id, projectLabel: main.label, firstLeads };
}

/**
 * Positions this session already showed. Every project, domain, member and element it still has keeps
 * its place, as do the concepts outside every domain, so a save moves nothing on the map and only
 * what is new looks for room; a concept that comes back is a seed at the place it last had, which the
 * layout takes while it is clear. A domain that came in no project goes, once, to the project that
 * lists it, if that one stood with its domains when the domain came; a project whose own file or first
 * list is saved after its domains takes its place over them. `shownNames` are the names on the map,
 * which a new concept stays off. A domain in `settling` is a pin and a seed at once with its
 * members left out, so the layout sets that star out again and moves it as little as it must. Names
 * measured in another face (the product font arriving after the folder settled) pin nothing, and
 * neither does another folder. Pins are not stored yet.
 */
export function flatGraphPins(folder: string | null, model: DialModel, face: string, settling: ReadonlySet<string> = NONE_SETTLING, shownNames: ReadonlyMap<string, Box> = NO_NAMES): RememberedPins | null {
  const memory = remembered;
  if (memory === null || memory.face !== face || !isRemembered(folder)) return null;
  const positions = projectPlaces(model, memory);
  const goesToIts = (domainId: string) => {
    const project = model.projectOf.get(domainId);
    return project !== undefined && positions.has(project) && memory.awaitingProject.get(domainId)?.has(project) === true;
  };
  const seeds = new Map<string, Point>();
  for (const d of model.domains) {
    const was = memory.positions.get(d.id);
    const members = memory.itemsByDomain.get(d.id);
    if (!was || members === undefined) continue;
    if (goesToIts(d.id)) continue;
    positions.set(d.id, was);
    if (settling.has(d.id)) {
      seeds.set(d.id, was);
      continue;
    }
    for (const id of itemsOf(model, d.id)) {
      const had = members.get(id);
      if (had === undefined) continue;
      positions.set(id, memory.positions.get(id)!);
      for (const element of fanOf(model, id, d.id)) if (had.has(element)) positions.set(element, memory.positions.get(element)!);
    }
  }
  const orphans = model.orphanIds.filter((id) => memory.orphans.has(id));
  // A picture with nothing else left in place is fitted whole, its orphans with it.
  if (positions.size > 0) for (const id of orphans) positions.set(id, memory.positions.get(id)!);
  if (memory.gone.size > 0) for (const id of conceptsOf(model)) {
    const at = positions.has(id) ? undefined : memory.gone.get(id);
    if (at) seeds.set(id, at);
  }
  // A domain's own title is part of its star already.
  const names = [...shownNames].filter(([id]) => positions.has(id) && !model.domainById.has(id) && !isProject(model, id)).map(([, box]) => box);
  const unchanged = model.domains.every((d) => memory.signatureByDomain.get(d.id) === domainSignature(model, d.id)) && orphans.length === model.orphanIds.length && orphans.length === memory.orphans.size;
  return { positions, seeds, compactTitles: memory.compactTitles, fittedAt: unchanged ? memory.fittedAt : null, names };
}

const NONE_SETTLING: ReadonlySet<string> = new Set();
const NO_NAMES: ReadonlyMap<string, Box> = new Map();

/**
 * Remembers a graph only once its folder has settled: a provisional build mid-read never pins the
 * next one, so a streamed read and a one-shot open of the same folder land on the same picture. A
 * layout that answers after the person moved to another folder is not remembered.
 */
export function settleFlatGraph(folder: string | null, model: DialModel, layout: FlatGraphLayout, state: DialPlacementState, face: string): void {
  if (state === "settled" && isRemembered(folder)) rememberFlatGraph(model, layout, face);
}

function rememberFlatGraph(model: DialModel, layout: FlatGraphLayout, face: string): void {
  const positions = new Map([...layout.positions, ...layout.itemAt]);
  const before = remembered;
  const stoodThen = new Set(before?.projectByDomain.values());
  const awaits = (id: string) => before !== null && projectOf(model, id) === undefined && (!before.positions.has(id) || before.awaitingProject.has(id));
  remembered = {
    face,
    positions,
    gone: placesOfTheGone(remembered, face, positions),
    compactTitles: layout.compactTitles,
    fittedAt: (layout as FittedLayout).fittedAt ?? null,
    orphans: new Set(layout.orphanIds),
    itemsByDomain: new Map(model.domains.map((d) => [d.id, new Map([...itemsOf(model, d.id)].map((id) => [id, new Set(fanOf(model, id, d.id))]))])),
    projectByDomain: new Map(model.domains.flatMap((d) => { const project = projectOf(model, d.id); return project === undefined ? [] : [[d.id, project] as const]; })),
    awaitingProject: new Map(model.domains.filter(({ id }) => awaits(id)).map(({ id }) => [id, before?.awaitingProject.get(id) ?? stoodThen] as const)),
    projects: new Set(model.projects.map(({ id }) => id)),
    mainProjectId: model.projectId,
    firstLeads: model.firstLeads,
    signatureByDomain: new Map(model.domains.map((d) => [d.id, domainSignature(model, d.id)])),
  };
}

/**
 * The scene the painter draws from a placed layout, its domains in `order`: the model's circular
 * order, which Rust places by, never a remembered one, which would seed the picture. O(positions + items).
 */
export function flatGraphScene(order: readonly string[], tokens: FlatGraphLayoutTokens, graph: FittedLayout): DialScene {
  const itemById = new Map<string, DialItem>();
  const clusters: DialCluster[] = graph.clusters.map((c) => {
    const items = c.items.map((it) => {
      const at = graph.itemAt.get(it.id)!;
      const item: DialItem = { id: it.id, direct: it.direct, x: at.x, y: at.y, elementIds: [...it.elementIds], elementPitch: tokens.elementPitch };
      itemById.set(it.id, item);
      return item;
    });
    return { domainId: c.domainId, step: 0, angle: Math.atan2(c.centre.y, c.centre.x), chip: c.centre, footprint: c.footprint, items };
  });
  const orphanCentre = graph.orphanIds.length > 0 ? graph.positions.get(graph.orphanIds[0]!)! : { x: 0, y: 0 };
  return {
    graph,
    order: [...order],
    clusters,
    clusterByDomain: new Map(clusters.map((c) => [c.domainId, c])),
    itemById,
    orphans: { ids: [...graph.orphanIds], centre: orphanCentre, pitch: tokens.orphanPitch, radius: tokens.orphanPitch * Math.sqrt(graph.orphanIds.length) },
    extent: graph.extent,
    positions: graph.positions,
    medianElementPitch: tokens.elementPitch,
  };
}
