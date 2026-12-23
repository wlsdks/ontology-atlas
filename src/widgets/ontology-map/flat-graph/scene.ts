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

/** How many elements fan round an item. */
const fanOf = (model: DialModel, itemId: string, domainId: string): number =>
  (itemId === directItemId(domainId) ? model.domainById.get(domainId)!.directElementIds : (model.capabilityById.get(itemId)?.elementIds ?? [])).length;

/**
 * Positions this session already showed: a domain and every member it still has keep their places,
 * so a concept that comes or goes moves nothing around it and only the new one looks for room; so do
 * the concepts outside every domain. A member that gained elements is a seed: it stays while its
 * larger fan still has the room, and a domain that grew over another moves off it, both in the
 * layout. A domain more than half new starts its single re-run from where it stood. Names measured in another
 * face (the product font arriving after the folder settled) pin nothing, and neither does another folder.
 * Pins are not stored yet.
 */
export function flatGraphPins(folder: string | null, model: DialModel, face: string): RememberedPins | null {
  const memory = remembered;
  if (memory === null || memory.face !== face || !isRemembered(folder)) return null;
  const positions = new Map<string, Point>();
  const seeds = new Map<string, Point>();
  for (const d of model.domains) {
    const was = memory.positions.get(d.id);
    const members = memory.itemsByDomain.get(d.id);
    if (!was || members === undefined) continue;
    const items = [...itemsOf(model, d.id)];
    const kept = items.filter((id) => members.has(id));
    if (items.length - kept.length > Math.max(1, kept.length)) {
      seeds.set(d.id, was);
      continue;
    }
    positions.set(d.id, was);
    for (const id of kept) (fanOf(model, id, d.id) > members.get(id)! ? seeds : positions).set(id, memory.positions.get(id)!);
  }
  // A picture with no domain left in place is fitted whole, its orphans with it.
  const orphans = model.orphanIds.filter((id) => memory.orphans.has(id));
  if (positions.size > 0) for (const id of orphans) positions.set(id, memory.positions.get(id)!);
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
  remembered = {
    face,
    positions,
    compactTitles: layout.compactTitles,
    fittedAt: (layout as FittedLayout).fittedAt ?? null,
    orphans: new Set(layout.orphanIds),
    itemsByDomain: new Map(model.domains.map((d) => [d.id, new Map([...itemsOf(model, d.id)].map((id) => [id, fanOf(model, id, d.id)]))])),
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
