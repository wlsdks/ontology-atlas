import type { Box, DialLabels, DialModel } from "../../../dial/dial-shapes";
import type { GraphAttention } from "../../../flat-graph/attention";
import { conceptRadiusPx, drawnGrowth } from "../../../flat-graph/marks";
import { admitNamesAt, selectedDiscRadius, startNamesFrom } from "../../../flat-graph/names";
import type { NameAdmission, NameInput } from "../../../flat-graph/names/placed-name";
import { stepScale, zoomFloorOf, zoomStep } from "../../../flat-graph/names/zoom-step";
import type { FlatGraphLayout, FlatGraphPaintTokens } from "../../../flat-graph/flat-graph-shapes";
import type { FramedMark, SelectionZoomIn } from "../../../model/camera/flat-selection-camera";

/** Rounding of a name box edge to canvas pixels. */
const EDGE_PX = 0.5;

export interface GraphSelectionZoomInput {
  model: DialModel;
  layout: FlatGraphLayout;
  paint: FlatGraphPaintTokens;
  attention: GraphAttention;
  labels: DialLabels | null;
  measureText(text: string, font: string): number;
  fontFamily: string;
  elementLabel(id: string): string | null;
  staleByDomain: ReadonlyMap<string, number> | null;
  medianElementPitch: number;
  /** The line under the project's disc that names must keep off, as the frame admits them. */
  hubCaption: string | null;
  /** The selection, its domain and the lit concepts inside it: what must read clear. */
  near: ReadonlySet<string>;
  /** What must stay framed, names included, at any zoom taken: `near` itself or a wider lit set. */
  framed: ReadonlySet<string>;
  domainId: string | null;
  /** The scale the map opens at, against which discs grow. */
  entryScale: number;
  maxScale: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX - EDGE_PX && b.minX < a.maxX - EDGE_PX && a.minY < b.maxY - EDGE_PX && b.minY < a.maxY - EDGE_PX;
}

function onDisc(b: Box, x: number, y: number, r: number): boolean {
  const nx = Math.min(b.maxX, Math.max(b.minX, x));
  const ny = Math.min(b.maxY, Math.max(b.minY, y));
  return Math.hypot(nx - x, ny - y) < r - EDGE_PX;
}

interface ZoomReading {
  marksAt(scale: number): FramedMark[];
  /** Whether no two names in `near` overlap and none sits on another concept's disc there, counting only pairs that involve `of` unless it is null. */
  namesApart(scale: number, of: string | null): boolean;
  ringClear(scale: number): boolean;
  namedCount(scale: number): number;
  landAt(scale: number): void;
}

/** A selection's zoom, told where the camera takes it, so the frame starts its names on the sides weighed there. */
export interface NamedSelectionZoom extends SelectionZoomIn {
  landAt(scale: number): void;
}

/** One name admission per zoom step asked, as the frame would admit it there. */
function zoomReading(input: GraphSelectionZoomInput): ZoomReading {
  const { model, layout, paint, attention, near, domainId } = input;
  const focus = attention.focusId!;
  const at = (id: string) => layout.positions.get(id) ?? layout.itemAt.get(id);
  const radiusAt = (id: string, scale: number, growth: number) => conceptRadiusPx(model, layout, paint, id, scale, growth, input.medianElementPitch);
  const ringClear = (scale: number) => {
    if (domainId === null || domainId === focus) return true;
    const a = at(focus);
    const b = at(domainId);
    if (!a || !b) return true;
    const growth = drawnGrowth(model, layout, paint, scale / input.entryScale, scale);
    const ring = selectedDiscRadius(radiusAt(focus, scale, growth), paint, growth) + paint.selectedRingGapPx;
    return Math.hypot(a.x - b.x, a.y - b.y) * scale - ring - radiusAt(domainId, scale, growth) >= paint.selectedDiscGapPx;
  };
  const admissions = new Map<number, NameAdmission>();
  const namesAt = (scale: number): NameInput => {
    const stepAt = stepScale(zoomStep(scale, paint.zoomStepsPerOctave), paint.zoomStepsPerOctave);
    const stepGrowth = drawnGrowth(model, layout, paint, stepAt / input.entryScale, stepAt);
    return {
      model, layout, tokens: paint, labels: input.labels, measureText: input.measureText, fontFamily: input.fontFamily, scale, growth: stepGrowth,
      elementLabel: input.elementLabel, staleByDomain: input.staleByDomain, lit: attention.lit, focusId: focus, selected: true,
      named: attention.named, reach: attention.reach, lines: attention.lines, attentionKey: attention.key,
      // A selected capability's elements open round it as the frame draws it, and its names keep off every other element dot.
      openStarId: model.capabilityById.has(focus) ? focus : null,
      discRadius: (id) => radiusAt(id, stepAt, stepGrowth), elementSpacingPx: input.medianElementPitch * scale, hubCaption: input.hubCaption,
      zoomFloorScale: zoomFloorOf(input.entryScale),
    };
  };
  const admissionAt = (scale: number): NameAdmission => {
    const step = zoomStep(scale, paint.zoomStepsPerOctave);
    let admission = admissions.get(step);
    if (!admission) admissions.set(step, (admission = admitNamesAt(namesAt(scale))));
    return admission;
  };
  const landAt = (scale: number) => startNamesFrom(namesAt(scale), admissionAt(scale));
  const discAt = (id: string, scale: number) => {
    const growth = drawnGrowth(model, layout, paint, scale / input.entryScale, scale);
    const own = radiusAt(id, scale, growth);
    return id === focus && !model.domainById.has(id) ? selectedDiscRadius(own, paint, growth) : own;
  };
  const marksAt = (scale: number): FramedMark[] => {
    const admission = admissionAt(scale);
    const marks = new Map<string, FramedMark>();
    for (const id of input.framed) {
      const p = admission.anchors.get(id) ?? at(id);
      if (!p) continue;
      const r = discAt(id, scale) + (id === focus ? paint.selectedRingGapPx + paint.selectedRingPx : 0);
      marks.set(id, { x: p.x, y: p.y, box: { minX: -r, maxX: r, minY: -r, maxY: r } });
    }
    // The selection's own elements stand in its fan with their names, which the frame keeps as it keeps the selection's.
    const own = model.capabilityById.get(focus)?.elementIds ?? [];
    for (const id of own) {
      const p = admission.anchors.get(id);
      if (!p || marks.has(id)) continue;
      const r = discAt(id, scale);
      marks.set(id, { x: p.x, y: p.y, box: { minX: -r, maxX: r, minY: -r, maxY: r } });
    }
    for (const n of admission.names) {
      const box = marks.get(n.id)?.box;
      if (!box) continue;
      box.minX = Math.min(box.minX, n.box.minX);
      box.maxX = Math.max(box.maxX, n.box.maxX);
      box.minY = Math.min(box.minY, n.box.minY);
      box.maxY = Math.max(box.maxY, n.box.maxY);
    }
    const focusMark = marks.get(focus);
    return focusMark ? [focusMark, ...[...marks.values()].filter((m) => m !== focusMark)] : [...marks.values()];
  };
  const namesApart = (scale: number, of: string | null) => {
    const admission = admissionAt(scale);
    const pad = paint.namePadPx;
    const glyphs = admission.names.filter((n) => near.has(n.id)).map((n) => {
      const p = admission.anchors.get(n.id) ?? at(n.id)!;
      return { id: n.id, box: { minX: p.x * scale + n.box.minX + pad, maxX: p.x * scale + n.box.maxX - pad, minY: p.y * scale + n.box.minY + pad, maxY: p.y * scale + n.box.maxY - pad } };
    });
    const weighed = (a: string, b: string) => a !== b && (of === null || a === of || b === of);
    for (let i = 0; i < glyphs.length; i += 1) {
      for (let j = i + 1; j < glyphs.length; j += 1) if (weighed(glyphs[i]!.id, glyphs[j]!.id) && overlaps(glyphs[i]!.box, glyphs[j]!.box)) return false;
    }
    for (const id of near) {
      const p = at(id);
      if (!p) continue;
      const r = discAt(id, scale);
      for (const g of glyphs) if (weighed(g.id, id) && onDisc(g.box, p.x * scale, p.y * scale, r)) return false;
    }
    return true;
  };
  const namedCount = (scale: number) => {
    const ids = admissionAt(scale).ids;
    let count = 0;
    for (const id of near) if (ids.has(id)) count += 1;
    return count;
  };
  return { marksAt, namesApart, ringClear, namedCount, landAt };
}

/**
 * How well a zoom reads a capability's selection, in order: no two names in `near` overlap or sit
 * on one of its discs; the selection's ring keeps `selectedDiscGapPx` from its domain disc; how
 * many of `near` are named. It reads clear once the first two hold. And what `framed` covers
 * there, each name on the side it takes.
 */
export function graphSelectionZoom(input: GraphSelectionZoomInput): NamedSelectionZoom {
  const reading = zoomReading(input);
  const scoreAt = (scale: number) => [reading.namesApart(scale, null) ? 1 : 0, reading.ringClear(scale) ? 1 : 0, reading.namedCount(scale)];
  const readsAt = (scale: number) => reading.namesApart(scale, null) && reading.ringClear(scale);
  return { maxScale: input.maxScale, readsAt, scoreAt, marksAt: reading.marksAt, landAt: reading.landAt };
}

/**
 * The least distance between two of `points` that do not coincide, Infinity when no such pair exists:
 * no zoom can part coincident points, so they neither block the zoom nor ask for all of it. O(n²), n a domain's members.
 */
function nearestPairDistance(points: readonly { x: number; y: number }[]): number {
  let least = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const distance = Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y);
      if (distance > 0) least = Math.min(least, distance);
    }
  }
  return least;
}

export interface DomainSelectionZoomInput {
  /** The domain's member capabilities, in world units. */
  members: readonly { x: number; y: number }[];
  /** The most screen distance between the two closest members' centres the zoom reaches for. */
  apartPx: number;
  /** The domain's star as the frame draws it at a scale, the domain's own block first. */
  starAt(scale: number): readonly FramedMark[];
  maxScale: number;
}

/**
 * A domain's selection zooms in until its star fills the free map: the score grows with the
 * separation of its two closest members up to `apartPx` and no further, so the frame takes the
 * largest scale at which the star still fits, or the least at which those members stand `apartPx` apart.
 * A domain with fewer than two members spaces the closest two marks of its star instead.
 */
export function domainSelectionZoom(input: DomainSelectionZoomInput): SelectionZoomIn {
  const members = nearestPairDistance(input.members);
  const nearest = Number.isFinite(members) ? members : nearestPairDistance(input.starAt(input.maxScale));
  const readsAt = (scale: number) => nearest * scale >= input.apartPx;
  return { maxScale: input.maxScale, readsAt, scoreAt: (scale) => [Math.min(nearest * scale, input.apartPx)], marksAt: input.starAt };
}

/**
 * An element's selection reads once its own name is apart from the names and discs in `near`, and
 * nothing else earns zoom: an element's picture is its lines, so the frame zooms in no further
 * than that separation needs and only while every far end in `framed` still fits.
 */
export function elementSelectionZoom(input: GraphSelectionZoomInput): NamedSelectionZoom {
  const reading = zoomReading(input);
  const focus = input.attention.focusId!;
  const readsAt = (scale: number) => reading.namesApart(scale, focus);
  const scoreAt = (scale: number) => [readsAt(scale) ? 1 : 0];
  return { maxScale: input.maxScale, readsAt, scoreAt, marksAt: reading.marksAt, landAt: reading.landAt };
}
