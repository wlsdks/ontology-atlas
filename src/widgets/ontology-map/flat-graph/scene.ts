import type { DialPlacementState } from "../dial/placement";
import type { DialCluster, DialItem, DialModel, DialScene, Point } from "../dial/dial-shapes";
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

/** Each project's remembered place. The first one that took over domains of a project now gone, as a new id does, stands where that one stood. O(projects + domains). */
function projectPlaces(model: DialModel, memory: FlatGraphMemory): Map<string, Point> {
  const places = new Map<string, Point>();
  const taken = new Set(model.projects.map(({ id }) => id));
  for (const { id, domainIds } of model.projects) {
    const before = memory.positions.has(id) ? id : domainIds.map((d) => memory.projectByDomain.get(d)).find((was) => was !== undefined && !taken.has(was));
    const at = before === undefined ? undefined : memory.positions.get(before);
    if (!at) continue;
    taken.add(before!);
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
 * Positions this session already showed: a domain and every member it still has keep their places,
 * so a concept that comes or goes moves nothing around it and only the new one looks for room; so do
 * the concepts outside every domain. Names measured in another face (the product font arriving after
 * the folder settled) pin nothing, and neither does another folder. Pins are not stored yet.
 *
 * In a folder of several projects, and in one whose only project stands off the middle since another
 * beside it left, every project and element keeps its place too, whatever is added and whichever
 * project a domain now belongs to; a concept that comes back is a seed at the place it last had, which
 * the layout takes while it is clear; and a domain drawn for one save in no project, its file written
 * before the project's list, looks for room by its project as a new one does. In any other folder a
 * member that gained elements is a seed: it stays while its larger fan still has the room, and a domain
 * that grew over another moves off it, both in the layout; and a domain more than half new starts its single re-run from where it stood.
 */
export function flatGraphPins(folder: string | null, model: DialModel, face: string): RememberedPins | null {
  const memory = remembered;
  if (memory === null || memory.face !== face || !isRemembered(folder)) return null;
  const positions = new Map<string, Point>();
  const seeds = new Map<string, Point>();
  const places = projectPlaces(model, memory);
  const allStay = model.projects.length > 1 || [...places.values()].some((at) => at.x !== 0 || at.y !== 0);
  for (const d of model.domains) {
    const was = memory.positions.get(d.id);
    const members = memory.itemsByDomain.get(d.id);
    if (!was || members === undefined) continue;
    if (memory.awaitingProject.has(d.id) && projectOf(model, d.id) !== undefined) continue;
    const items = [...itemsOf(model, d.id)];
    const kept = items.filter((id) => members.has(id));
    if (!allStay && items.length - kept.length > Math.max(1, kept.length)) {
      seeds.set(d.id, was);
      continue;
    }
    positions.set(d.id, was);
    for (const id of kept) {
      const fan = fanOf(model, id, d.id);
      const had = members.get(id)!;
      (!allStay && fan.length > had.size ? seeds : positions).set(id, memory.positions.get(id)!);
      if (allStay) for (const element of fan) if (had.has(element)) positions.set(element, memory.positions.get(element)!);
    }
  }
  if (allStay) for (const [id, at] of places) positions.set(id, at);
  // A picture with no domain left in place is fitted whole, its orphans with it.
  const orphans = model.orphanIds.filter((id) => memory.orphans.has(id));
  if (positions.size > 0) for (const id of orphans) positions.set(id, memory.positions.get(id)!);
  if (allStay && memory.gone.size > 0) for (const id of conceptsOf(model)) {
    const at = positions.has(id) ? undefined : memory.gone.get(id);
    if (at) seeds.set(id, at);
  }
  const unchanged = model.domains.every((d) => memory.signatureByDomain.get(d.id) === domainSignature(model, d.id)) && orphans.length === model.orphanIds.length && orphans.length === memory.orphans.size;
  return { positions, seeds, compactTitles: memory.compactTitles, fittedAt: unchanged ? memory.fittedAt : null };
}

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
  const isNewAndLoose = (id: string) => before !== null && !before.positions.has(id) && projectOf(model, id) === undefined;
  remembered = {
    face,
    positions,
    gone: placesOfTheGone(remembered, face, positions),
    compactTitles: layout.compactTitles,
    fittedAt: (layout as FittedLayout).fittedAt ?? null,
    orphans: new Set(layout.orphanIds),
    itemsByDomain: new Map(model.domains.map((d) => [d.id, new Map([...itemsOf(model, d.id)].map((id) => [id, new Set(fanOf(model, id, d.id))]))])),
    projectByDomain: new Map(model.domains.flatMap((d) => { const project = projectOf(model, d.id); return project === undefined ? [] : [[d.id, project] as const]; })),
    awaitingProject: new Set(model.domains.map(({ id }) => id).filter(isNewAndLoose)),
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
