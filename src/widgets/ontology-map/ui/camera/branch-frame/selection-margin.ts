import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { isProject } from "../../../dial/dial-model";
import { createMeasureText } from "../../../dial/fit";
import { branchMemberCount } from "../../../dial/branches/member-disclosure";
import { branchNameLines, branchTextStyle } from "../../../dial/branches/text";
import { readDialTokens } from "../../../dial/tokens";
import type { DialModel, DialWorld } from "../../../dial/dial-shapes";
import {
  SELECTION_NUDGE_MARGIN_PX, selectionFrameTarget, selectionNudgeTarget, type FramedMark, type FreeMapRect,
} from "../../../model/camera/flat-selection-camera";
import type { TopologyWorld } from "../../world/topology-world";
import { cachedGraphAttention } from "../../../flat-graph/attention";
import { lastDrawnStale, lastOpenedDomainStar } from "../../../flat-graph/frame";
import { graphDiscRadiusPx } from "../../../flat-graph/marks";
import { selectedDiscRadius } from "../../../flat-graph/names";
import { memberNameReachPx, nameReachBox, type NameReachInput } from "../../../flat-graph/names/sides";
import { domainTitleBlocks } from "../../../flat-graph/names/titles";
import { domainStarIds, domainStarRooms, openRadiusPx, type StarRoom } from "../../../flat-graph/open-star";
import { readFlatGraphTokens } from "../../../flat-graph/tokens";
import type { FlatGraphPaintTokens } from "../../../flat-graph/flat-graph-shapes";
import { labelFontFamily } from "../../../render/labels";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { computeEffectiveCameraScaleMax, computeEffectiveCameraScaleMin, drawsFlatGraph } from "../target/zoom-range";
import { domainSelectionZoom, elementSelectionZoom, graphSelectionZoom } from "./graph-selection-zoom";

const staleBounds = new WeakMap<DialModel, ReadonlyMap<string, number>>();

/** Every member stale: the widest caption a domain block can draw, whatever the evidence says. */
export function staleBound(model: DialModel): ReadonlyMap<string, number> {
  let bound = staleBounds.get(model);
  if (!bound) staleBounds.set(model, (bound = new Map(model.domains.map((d) => [d.id, d.capabilityCount + d.elementCount]))));
  return bound;
}

/**
 * On the Flat graph a click frames the selection, its domain and the lit concepts inside it with every side their names may
 * take (the whole lit reach when it fits), radii at the largest growth so the frame holds at any zoom. A domain frames its own
 * star instead, zooming until it fills the free map or its members stand `domainApartMaxPx` apart; partner domains may leave.
 */
function graphSelectionFrame(
  world: TopologyWorld, dial: DialWorld, id: string, camera: CameraTarget, viewport: { width: number; height: number }, free: FreeMapRect,
  band: { entryScale: number; maxScale: number; zoomBase: number; centred: boolean },
): CameraTarget | null {
  const { model } = dial;
  const paint = readFlatGraphTokens().paint;
  const growth = paint.growthMax;
  const radius = (of: string) => {
    if (model.domainById.has(of)) return graphDiscRadiusPx("domain", 0, paint, growth);
    const cap = model.capabilityById.get(of);
    const own = graphDiscRadiusPx(cap || !model.domainOf.has(of) ? "capability" : "element", cap?.elementIds.length ?? 0, paint, growth);
    return of === id ? selectedDiscRadius(own, paint, growth) : own;
  };
  const measureText = createMeasureText();
  const fontFamily = labelFontFamily();
  if (model.domainById.has(id)) {
    const titles = domainTitleBlocks({ model, tokens: paint, labels: dial.labels ?? null, measureText, fontFamily });
    const home = world.nodeById.get(id);
    const title = titles.get(id);
    const domainPx = radius(id);
    const half = Math.max(domainPx, title?.halfWidthPx ?? 0);
    const block: FramedMark[] = home ? [{ x: home.x, y: home.y, box: { minX: -half, maxX: half, minY: Math.min(-domainPx, title?.topPx ?? 0), maxY: Math.max(domainPx, title?.bottomPx ?? 0) } }] : [];
    // Members and their elements as the opened star draws them at each scale; names are re-admitted where the frame lands.
    const { capabilities, elements } = domainStarIds(model, id);
    const rooms = domainStarRooms(model, dial.scene.graph!, id, paint);
    const opened = [...capabilities, ...elements].flatMap((of) => {
      const node = world.nodeById.get(of);
      const room = rooms.get(of);
      if (!node || !room) return [];
      const label = model.capabilityById.get(of)?.label;
      const namePx = label ? memberNameReachPx({ tokens: paint, measureText, fontFamily }, label) : 0;
      return [{ node, room, own: radius(of), nearestOwn: room.nearestId === null ? 0 : radius(room.nearestId), namePx, outLeft: home !== undefined && node.x < home.x }];
    });
    // The zoom weighs the star alone; its names take only the width the star leaves, so they move the pan, never the scale.
    const spanPx = free.maxX - free.minX - paint.frameMarginPx * 2;
    const byName = opened.flatMap((m, i) => (m.namePx > 0 ? [i] : [])).sort((a, b) => opened[a]!.namePx - opened[b]!.namePx || a - b);
    const starAt = (scale: number): FramedMark[] => domainStarMarks(block, opened, byName, scale, domainPx, paint, spanPx);
    const zoom = domainSelectionZoom({
      members: capabilities.flatMap((of) => world.nodeById.get(of) ?? []), apartPx: paint.domainApartMaxPx, starAt, maxScale: band.maxScale,
    });
    // Panned as it draws at the deepest zoom, the star's largest: fixed sets whatever scale the frame starts from, so a landing
    // frames to itself. With every name's whole width first, then the star alone, the set a zoom-out falls back on.
    const largest = [domainStarMarks(block, opened, byName, band.maxScale, domainPx, paint, Infinity), domainStarMarks(block, opened, byName, band.maxScale, domainPx, paint, 0)];
    return selectionFrameTarget(camera, largest, viewport, free, paint.frameMarginPx, band.entryScale, zoom);
  }
  const attention = cachedGraphAttention(model, id, true);
  const elementLabel = (of: string) => world.nodeById.get(of)?.label ?? null;
  const input: NameReachInput = {
    model, tokens: paint, labels: dial.labels ?? null, measureText, fontFamily, growth,
    selected: true, focusId: id, named: attention.named, lit: attention.lit, reach: attention.reach, discRadius: radius,
    elementLabel, staleByDomain: staleBound(model),
  };
  const domainId = model.domainOf.get(id) ?? null;
  const near = new Set([id]);
  const whole = new Set([id]);
  if (domainId !== null) near.add(domainId);
  const owner = model.capabilityOf.get(id);
  if (owner) near.add(owner);
  for (const line of attention.lines) {
    for (const end of [line.from, line.to]) {
      whole.add(end);
      if (domainId !== null && model.domainOf.get(end) === domainId) near.add(end);
    }
  }
  for (const of of near) whole.add(of);
  const marks = (ids: ReadonlySet<string>) => [...ids].flatMap((of): FramedMark[] => {
    const node = world.nodeById.get(of);
    return node ? [{ x: node.x, y: node.y, box: nameReachBox(input, of) }] : [];
  });
  const element = !model.capabilityById.has(id) && model.domainOf.has(id);
  // A member of the star open on the map keeps the zoom that opened it: its own mark always fits there, so the frame only pans.
  const inOpenStar = domainId !== null && domainId === lastOpenedDomainStar();
  const zoomBase = Math.max(band.zoomBase, projectAloneScale(world, model, id, free, paint.frameMarginPx) ?? 0);
  const capped = Math.min(band.maxScale, zoomBase * paint.selectZoomMaxRatio);
  // The zoom reads the side each name takes, which turns on the captions as drawn: the widest ones would send it elsewhere.
  const drawnStale = lastDrawnStale(model);
  const zoom = (element ? elementSelectionZoom : graphSelectionZoom)({
    model, layout: dial.scene.graph!, paint, attention, labels: dial.labels ?? null, measureText, fontFamily, elementLabel,
    staleByDomain: drawnStale === undefined ? staleBound(model) : drawnStale, medianElementPitch: dial.scene.medianElementPitch, hubCaption: null, near, framed: element ? whole : near, domainId,
    entryScale: band.entryScale, maxScale: inOpenStar ? Math.max(capped, camera.tscale) : capped,
  });
  const farEnds = [...whole].filter((of) => !near.has(of)).flatMap((of) => world.nodeById.get(of) ?? []);
  const own = world.nodeById.get(id)!;
  const disc = radius(id);
  // Short of every name, the near group with each far end's own mark: the lines' ends stay on the free map, named where they land.
  const ends = farEnds.map((end): FramedMark => {
    const r = radius(end.id);
    return { x: end.x, y: end.y, box: { minX: -r, maxX: r, minY: -r, maxY: r } };
  });
  const withEnds = [...marks(near), ...ends];
  const sets = inOpenStar ? [marks(whole), withEnds, marks(near), [{ x: own.x, y: own.y, box: { minX: -disc, maxX: disc, minY: -disc, maxY: disc } }]] : [marks(whole), withEnds, marks(near)];
  const target = selectionFrameTarget(camera, sets, viewport, free, paint.frameMarginPx, band.entryScale, zoom, farEnds, band.centred);
  zoom.landAt(target?.tscale ?? camera.tscale);
  return target;
}

/**
 * Of several projects, the zoom that fits the one `id` is in on the free map: the zoom-in is capped from there, as in a folder
 * of that project alone, since the others share the overview's width and would leave the selection a knot. O(concepts).
 */
function projectAloneScale(world: TopologyWorld, model: DialModel, id: string, free: FreeMapRect, marginPx: number): number | null {
  if (model.projects.length < 2) return null;
  const project = model.projectOf.get(model.domainOf.get(id) ?? id);
  if (project === undefined) return null;
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const node of world.nodeById.values()) {
    if (node.id !== project && model.projectOf.get(model.domainOf.get(node.id) ?? node.id) !== project) continue;
    box.minX = Math.min(box.minX, node.x);
    box.maxX = Math.max(box.maxX, node.x);
    box.minY = Math.min(box.minY, node.y);
    box.maxY = Math.max(box.maxY, node.y);
  }
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  const scale = Math.min((free.maxX - free.minX - marginPx * 2) / width, (free.maxY - free.minY - marginPx * 2) / height);
  return Number.isFinite(scale) && scale > 0 ? scale : null;
}

/** An open star's member as the domain frame weighs it: its node, its room in the star and its one-line name's reach. */
interface FramedStarMember {
  node: { x: number; y: number };
  room: StarRoom;
  own: number;
  nearestOwn: number;
  /** How far its one-line name reaches past its rim, 0 for an element. */
  namePx: number;
  /** Whether it stands left of its domain, so the side facing away from the domain is its left. */
  outLeft: boolean;
}

/** Width the star's names leave unspent in `spanPx`, px: float noise never makes a star that fits alone stop fitting. */
const NAME_ROOM_SLACK_PX = 0.5;

/**
 * A domain's star as the frame keeps it inside the free map at `scale`: the domain's block, then each member's opened disc with
 * room for its one-line name on the side facing away from the domain. Names take only the width left of `spanPx`, each whole or
 * not at all, shortest first (`byName`): a name that no longer fits is passed over for a shorter one. O(members).
 */
function domainStarMarks(
  block: readonly FramedMark[], members: readonly FramedStarMember[], byName: readonly number[], scale: number, domainPx: number, paint: FlatGraphPaintTokens,
  spanPx: number,
): FramedMark[] {
  const radii = members.map((m) => openRadiusPx(m.own, m.room, scale, domainPx, paint, m.nearestOwn));
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of block) {
    lo = Math.min(lo, m.x * scale + m.box.minX);
    hi = Math.max(hi, m.x * scale + m.box.maxX);
  }
  for (const [i, m] of members.entries()) {
    lo = Math.min(lo, m.node.x * scale - radii[i]!);
    hi = Math.max(hi, m.node.x * scale + radii[i]!);
  }
  const budget = spanPx - NAME_ROOM_SLACK_PX;
  const seated = new Uint8Array(members.length);
  let left = lo;
  let right = hi;
  if (hi - lo <= budget) {
    for (const i of byName) {
      const m = members[i]!;
      const nextLeft = m.outLeft ? Math.min(left, m.node.x * scale - radii[i]! - m.namePx) : left;
      const nextRight = m.outLeft ? right : Math.max(right, m.node.x * scale + radii[i]! + m.namePx);
      if (nextRight - nextLeft > budget) continue;
      seated[i] = 1;
      left = nextLeft;
      right = nextRight;
    }
  }
  const marks = [...block];
  for (const [i, { node, namePx, outLeft }] of members.entries()) {
    const r = radii[i]!;
    const name = seated[i] === 1 ? namePx : 0;
    marks.push({ x: node.x, y: node.y, box: { minX: outLeft ? -r - name : -r, maxX: outLeft ? r : r + name, minY: -r, maxY: r } });
  }
  return marks;
}

/**
 * Where a click selection slides the camera so the detail panel leaves it readable: on the Flat
 * graph the framing above, its zoom-in capped from `zoomBase` (`selectionZoomBase`), elsewhere a
 * sideways nudge until its name clears the panel. The Flat framing starts no lower than the
 * camera's zoom-out floor: a map that widened under the selection raises that floor past the zoom
 * the selection was made at, and a target below it is one the camera stops short of.
 */
export function selectionSlideTarget(
  world: TopologyWorld, dial: DialWorld | null | undefined, id: string, camera: CameraTarget, viewport: { width: number; height: number },
  insets: Pick<OntologyMapTokens, "safeInsetLeft" | "safeInsetRight" | "safeInsetTop" | "safeInsetBottom" | "overviewEntryRatio" | "cameraMaxZoomRatio" | "cameraScaleMax" | "cameraMinZoomRatio" | "cameraScaleMin">,
  overviewScale: number,
  zoomBase: number,
  centred = false,
): CameraTarget | null {
  const node = world.nodeById.get(id);
  if (!node) return null;
  if (dial?.scene.graph && !isProject(dial.model, id)) {
    const free = { minX: insets.safeInsetLeft, maxX: viewport.width - insets.safeInsetRight, minY: insets.safeInsetTop, maxY: viewport.height - insets.safeInsetBottom };
    const entryScale = overviewScale * insets.overviewEntryRatio;
    const maxScale = computeEffectiveCameraScaleMax(entryScale, insets.cameraMaxZoomRatio, insets.cameraScaleMax, world.dialScaleMax ?? undefined);
    const floor = computeEffectiveCameraScaleMin(entryScale, insets.cameraMinZoomRatio, insets.cameraScaleMin, drawsFlatGraph(world));
    const from = camera.tscale < floor ? { ...camera, tscale: floor } : camera;
    return graphSelectionFrame(world, dial, id, from, viewport, free, { entryScale, maxScale, zoomBase, centred }) ?? (from === camera ? null : from);
  }
  const span = viewport.width - insets.safeInsetLeft - insets.safeInsetRight;
  return selectionNudgeTarget(camera, node, viewport.width, { left: insets.safeInsetLeft, right: insets.safeInsetRight }, branchSelectionMargin(world, dial, id, camera.tscale, span));
}

/** Reserve the intended label positions, before collision handling clamps their painted boxes. */
export function branchSelectionMargin(world: TopologyWorld, dial: DialWorld | null | undefined, id: string, scale: number, freeWidth: number) {
  if (dial?.scene.graph) return SELECTION_NUDGE_MARGIN_PX;
  const focus = world.nodeById.get(id);
  const cluster = dial?.scene.branches ? dial.scene.clusterByDomain.get(dial.model.domainOf.get(id) ?? id) : null;
  if (!dial || !cluster || !focus) return SELECTION_NUDGE_MARGIN_PX;
  const tokens = readDialTokens();
  const measure = createMeasureText();
  const { font } = branchTextStyle("capability", "capability", tokens.labelScale);
  const count = branchMemberCount(dial.scene, cluster.domainId);
  const members = cluster.items.filter(item => !item.direct).slice(0, count);
  const ids = new Set([cluster.domainId, id, ...members.map(item => item.id)]);
  const ranges: { id: string; left: number; right: number }[] = [];
  for (const member of ids) {
    const node = world.nodeById.get(member);
    if (!node) continue;
    const x = (node.x - focus.x) * scale;
    if (member === cluster.domainId) {
      const half = (tokens.nameMaxPx + tokens.ledgerGapPx) / 2;
      ranges.push({ id: member, left: x - half, right: x + half });
    } else {
      const lines = branchNameLines(node.label, font, tokens.nameMaxPx, measure);
      const name = Math.max(...lines.map(line => measure(line, font)));
      const gap = tokens.discGlyphPx * 2 + tokens.chipMinPx;
      ranges.push({ id: member, left: x - (cluster.branchSide === -1 ? gap + name : gap), right: x + (cluster.branchSide === -1 ? gap : gap + name) });
    }
  }
  const margins = (items: typeof ranges, air = SELECTION_NUDGE_MARGIN_PX) => ({
    left: Math.max(air, -Math.min(...items.map(p => p.left)) + air),
    right: Math.max(air, Math.max(...items.map(p => p.right)) + air),
  });
  const whole = margins(ranges);
  return whole.left + whole.right <= freeWidth ? whole : margins(ranges.filter(p => p.id === id), freeWidth >= 400 ? SELECTION_NUDGE_MARGIN_PX : 24);
}
