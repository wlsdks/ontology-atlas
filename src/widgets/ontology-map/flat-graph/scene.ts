import type { DialPlacementState } from "../dial/placement";
import type { DialCluster, DialItem, DialModel, DialScene, Point } from "../dial/dial-shapes";
import { byId } from "./id-order";
import { directItemId, type FittedLayout, type FittedScales, type FlatGraphLayout, type FlatGraphLayoutTokens, type FlatGraphMemory, type RememberedPins } from "./flat-graph-shapes";

let remembered: (FlatGraphMemory & { fittedAt: FittedScales | null; orphans: string }) | null = null;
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

/**
 * Positions this session already showed: an unchanged domain keeps its own and its members'
 * places, a changed one starts its single re-run from where it stood. Names measured in another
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
    const signature = memory.signatureByDomain.get(d.id);
    if (!was || signature === undefined) continue;
    if (signature !== domainSignature(model, d.id)) {
      seeds.set(d.id, was);
      continue;
    }
    positions.set(d.id, was);
    for (const id of d.capabilityIds) {
      const at = memory.positions.get(id);
      if (at) positions.set(id, at);
    }
    const direct = memory.positions.get(directItemId(d.id));
    if (direct) positions.set(directItemId(d.id), direct);
  }
  const unchanged = seeds.size === 0 && model.domains.every((d) => positions.has(d.id)) && memory.orphans === model.orphanIds.join("\n");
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
    orphans: model.orphanIds.join("\n"),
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
    memory: { order: [...order], radiusByStep: new Map(), angleById: new Map(), itemOrder: new Map() },
  };
}
