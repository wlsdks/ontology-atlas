import { FONT_WEIGHT } from '@/shared/ui/tokens/font-weight';

import { GLYPH_STROKE_UNITS, GLYPH_UNITS, typeGlyphPath } from '../lib/type-glyph-paths';
import { linkStroke, strokeDash } from '../model/link-stroke';
import { worldToScreen, type CameraView, type Viewport } from '../model/map-camera';
import {
  diamondGeometry,
  nodeOutline,
  nodeRadius,
  outlineExtent,
  sizeStep,
  SIZE_STEPS,
  titleStep,
  UNIT_CORNER_RATIO,
  UNIT_HALF_SIDE_RATIO,
  type NodeOutline,
  type TitleStep,
} from '../model/node-shape';
import type { MapPoint, OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import { shortTitle, TextRoom, type RoomBox } from '../model/text-room';
import { lightStrength, travelled, wayLinkLit, type WayLight } from '../model/way-light';
import type { OrganizationMapTokens } from './read-organization-map-tokens';

/** One frame of the organization map, painted `source-over` in screen pixels. */
export interface OrganizationMapPaint {
  ctx: CanvasRenderingContext2D;
  viewport: Viewport;
  dpr: number;
  view: CameraView;
  documents: readonly OrganizationMapDocument[];
  links: readonly OrganizationMapLink[];
  positionOf: (slug: string) => MapPoint | null;
  /** 1 for full ink, down to the recede alpha for what a selection does not touch. */
  emphasisOf: (slug: string) => number;
  /** 0 at rest to 1 lit: how far a document's lines show their basis (`stepLineLit`). */
  lineLitOf?: (slug: string) => number;
  selectedSlug: string | null;
  hoveredSlug: string | null;
  keyboardSlug: string | null;
  /** The pointer over the canvas, in its pixels, or `null`: the line nearest it keeps its name. */
  pointer?: MapPoint | null;
  /** The documents at an end of a line whose accounts differ (`differingEnds`), kept with the layout. */
  differsSlugs?: ReadonlySet<string>;
  /** The angle (radians) a document's not-known stub leaves at. */
  stubAngleOf: (slug: string) => number;
  tokens: OrganizationMapTokens;
  relationLabel: (says: string) => string;
  typeLabel: (type: OrganizationMapDocument['type']) => string;
  /**
   * Each word's measured width by font and text, kept across frames: the fonts never scale with
   * zoom, so a width holds until the fonts load or the text changes. The map clears it on fonts ready.
   */
  textWidths?: Map<string, number>;
  /** The relation being drawn: from a document to the pointer or the target, in world units. */
  pending?: { from: MapPoint; to: MapPoint } | null;
  /** The pending line asks for a way rather than a relation: drawn dotted and thin. */
  pendingWay?: boolean;
  /** The answered ways: their lines light hop by hop as the light crosses them, their ends wear the selected ring. */
  wayLight?: WayLight | null;
  /** Filled with what this frame drew, for the testability state; absent in the frame loop. */
  report?: OrganizationMapFrameReport | null;
}

/** What one frame drew, in canvas pixels: read by automation, never by the painter itself. */
export interface OrganizationMapFrameReport {
  /** `titled` when the frame drew the document's title. */
  documents: Array<{ slug: string; type: OrganizationMapDocument['type']; x: number; y: number; diameterPx: number; glyphPx: number; titled: boolean }>;
  /** `lit` 0 at rest to 1 lit; `patterned` when the frame drew its basis pattern at all. */
  links: Array<{ from: string; to: string; x1: number; y1: number; x2: number; y2: number; lit: number; patterned: boolean }>;
  /** Each drawn word's box: a title by its document, a line name by its two ends. */
  titles: Array<{ slug: string; left: number; top: number; right: number; bottom: number; backingAlpha: number }>;
  labels: Array<{ from: string; to: string }>;
}

const LINK_WIDTH_PX = 1;
const LINK_LIT_WIDTH_PX = 1.4;
const NODE_RING_WIDTH_PX = 1;
const SIGNAL_RING_WIDTH_PX = 1.5;
const SELECTED_RING_WIDTH_PX = 2;
const RING_GAP_PX = 3;
const DIFFERS_MARK_RADIUS_PX = 8;
/** The ground a title's backing reaches past its words, so a line stops short of the letters. */
const TITLE_PAD_PX = 2;
const LABEL_BACKING_ALPHA = 0.86;
const DOT_RADIUS_MIN_PX = 1.6;
/** The glyph's 24-unit box as a share of the radius: Lucide's ink fills about 20 of the 24. */
const GLYPH_SHARE_OF_RADIUS = 1.3;
const LABEL_PAD_PX = 3;
/** The clear room every word keeps from every other word and mark, as a share of a title's line height. */
const WORD_GAP_SHARE = 1 / 3;
/**
 * Where along a lit line its name may sit, from the selected document toward the neighbour, best
 * first: the middle, then either side of it. The first that finds room takes the name.
 */
const LABEL_PLACES = [0.5, 0.62, 0.38, 0.74, 0.26] as const;
/** A node this far outside the viewport is still drawn, so a ring or stub does not pop at the edge. */
const SCREEN_MARGIN_PX = 40;
/** Below this, a line's lit share is not drawn: an eased value never quite reaches 0 on its own. */
const LIT_EPSILON = 0.004;
const NO_DASH: number[] = [];
/** The pending way's dots: a round cap on a zero dash, three pixels apart. */
const WAY_PENDING_DASH = [0.01, 4];
/** The travelling light: a core and the soft halo around it, in screen pixels. */
const LIGHT_CORE_PX = 2.75;
const LIGHT_HALO_PX = 7;
const LIGHT_HALO_ALPHA = 0.24;
export const DIFFERS_SIGN = '≠';

const TITLE_WEIGHT: Record<TitleStep, number> = { anchor: FONT_WEIGHT.strong, hub: FONT_WEIGHT.emphasis, quiet: 400 };

/** The words' fonts, built once per token set (read once per mount), so a frame builds no font string. */
const fontsByTokens = new WeakMap<OrganizationMapTokens, { title: Record<TitleStep, string>; label: string }>();

function fontsOf(tokens: OrganizationMapTokens): { title: Record<TitleStep, string>; label: string } {
  let fonts = fontsByTokens.get(tokens);
  if (!fonts) {
    const title = (step: TitleStep) => `${TITLE_WEIGHT[step]} ${tokens.titlePx}px ${tokens.fontFamily}`;
    fonts = { title: { anchor: title('anchor'), hub: title('hub'), quiet: title('quiet') }, label: `${tokens.linkLabelPx}px ${tokens.fontFamily}` };
    fontsByTokens.set(tokens, fonts);
  }
  return fonts;
}

export function paintOrganizationMap(paint: OrganizationMapPaint): void {
  const { ctx, viewport, dpr, tokens } = paint;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  const screens = new Map<string, MapPoint>();
  for (const document of paint.documents) {
    const position = paint.positionOf(document.slug);
    if (position) screens.set(document.slug, worldToScreen(paint.view, viewport, position));
  }
  // Every node turns to a dot at the same zoom, decided by the least radius, never by a node's own.
  const dots = isDotZoom(paint.view.scale, tokens);
  const radiusPx = (document: OrganizationMapDocument) => {
    const r = nodeRadius(document.degree, tokens) * paint.view.scale;
    return dots ? Math.max(DOT_RADIUS_MIN_PX, r) : r;
  };
  const lineLitOf = paint.lineLitOf ?? ((slug: string) => (slug === paint.selectedSlug ? 1 : 0));
  const way = paint.wayLight ?? null;
  const litOf = (link: OrganizationMapLink) => Math.max(lineLitOf(link.from), lineLitOf(link.to), way ? wayLinkLit(way, link) : 0);
  const ordered = [...paint.links].sort((a, b) => litOf(a) - litOf(b));

  for (const link of ordered) {
    const from = screens.get(link.from);
    const to = screens.get(link.to);
    if (!from || !to) continue;
    paintLink(paint, link, from, to, litOf(link));
  }
  if (paint.pending) paintPendingLine(paint, paint.pending);
  if (way) paintWayLight(paint, way, screens);

  const byEmphasis = [...paint.documents].sort((a, b) => paint.emphasisOf(a.slug) - paint.emphasisOf(b.slug) || Number(a.slug === paint.selectedSlug) - Number(b.slug === paint.selectedSlug));
  for (const document of byEmphasis) {
    const at = screens.get(document.slug);
    if (!at) continue;
    const r = radiusPx(document);
    if (!onScreen(at, r, viewport)) continue;
    ctx.globalAlpha = paint.emphasisOf(document.slug);
    paintNode(paint, document, at, r, dots);
  }

  const selected = paint.selectedSlug;
  const named = way
    ? way.links.filter((link) => wayLinkLit(way, link) >= 0.5)
    : selected === null ? [] : paint.links.filter((link) => link.from === selected || link.to === selected);
  paintWords(paint, screens, radiusPx, named, dots);
  ctx.globalAlpha = 1;
}

/** The relation being drawn: one lit line, under the nodes so it leaves from the ring's edge. */
function paintPendingLine(paint: OrganizationMapPaint, pending: { from: MapPoint; to: MapPoint }): void {
  const { ctx, tokens, view, viewport } = paint;
  const from = worldToScreen(view, viewport, pending.from);
  const to = worldToScreen(view, viewport, pending.to);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = tokens.ink.selectedRing;
  ctx.lineWidth = paint.pendingWay ? LINK_LIT_WIDTH_PX : SELECTED_RING_WIDTH_PX;
  ctx.lineCap = 'round';
  ctx.setLineDash(paint.pendingWay ? WAY_PENDING_DASH : NO_DASH);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
}

/**
 * The light on the ways: one point per distinct hop the ways take at this step, where the light has
 * got to along it; after it arrives it rests at the far end and fades. Under the nodes, so it leaves
 * one mark and enters the next. Allocates nothing.
 */
function paintWayLight(paint: OrganizationMapPaint, way: WayLight, screens: ReadonlyMap<string, MapPoint>): void {
  const strength = lightStrength(way);
  if (strength <= 0) return;
  const { ctx, tokens } = paint;
  const along = travelled(way);
  const hop = Math.min(way.hops - 1, Math.floor(along));
  const share = Math.min(1, along - hop);
  const pairs = way.hopPairs[hop];
  if (!pairs) return;
  ctx.fillStyle = tokens.ink.selectedRing;
  for (let index = 0; index < pairs.length; index += 1) {
    const from = screens.get(pairs[index][0]);
    const to = screens.get(pairs[index][1]);
    if (!from || !to) continue;
    const x = from.x + (to.x - from.x) * share;
    const y = from.y + (to.y - from.y) * share;
    ctx.globalAlpha = strength * LIGHT_HALO_ALPHA;
    ctx.beginPath();
    ctx.arc(x, y, LIGHT_HALO_PX, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = strength;
    ctx.beginPath();
    ctx.arc(x, y, LIGHT_CORE_PX, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Whether the map draws every node as a dot: the least node's radius falls below the dot size. */
export function isDotZoom(scale: number, tokens: Pick<OrganizationMapTokens, 'radius' | 'dotBelowPx'>): boolean {
  return tokens.radius * scale < tokens.dotBelowPx;
}

function onScreen(at: MapPoint, r: number, viewport: Viewport): boolean {
  return at.x + r >= -SCREEN_MARGIN_PX && at.x - r <= viewport.width + SCREEN_MARGIN_PX && at.y + r >= -SCREEN_MARGIN_PX && at.y - r <= viewport.height + SCREEN_MARGIN_PX;
}

/** How far a node's drawn marks reach from its centre along either axis: its outline and its past-due ring. */
function outerReach(document: OrganizationMapDocument, r: number): number {
  return outlineExtent(nodeOutline(document.type), r) + (document.pastDue ? RING_GAP_PX + SIGNAL_RING_WIDTH_PX : 0);
}

/**
 * A line. At rest (`lit` 0) one thin solid stroke in the quiet ink, whatever its basis; lit (1)
 * its basis pattern (seen solid, written dashed, said dotted) in the lit ink and width. Between,
 * the two strokes cross-fade, so the pattern arrives and leaves without a snap. A line whose
 * accounts differ keeps the differ ink and its `≠` mark at rest and lit alike.
 */
function paintLink(paint: OrganizationMapPaint, link: OrganizationMapLink, from: MapPoint, to: MapPoint, lit: number): void {
  const { ctx, tokens } = paint;
  const alpha = Math.min(paint.emphasisOf(link.from), paint.emphasisOf(link.to));
  const stroke = linkStroke(link.bases);
  const litShare = lit < LIT_EPSILON ? 0 : lit > 1 - LIT_EPSILON ? 1 : lit;
  if (litShare < 1) {
    ctx.globalAlpha = alpha * (1 - litShare);
    ctx.strokeStyle = link.differs ? tokens.ink.differs : tokens.ink.link;
    ctx.lineWidth = LINK_WIDTH_PX;
    ctx.lineCap = 'butt';
    ctx.setLineDash(NO_DASH);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  const dash = litShare > 0 ? strokeDash(stroke, LINK_LIT_WIDTH_PX) : NO_DASH;
  if (litShare > 0) {
    ctx.globalAlpha = alpha * litShare;
    ctx.strokeStyle = link.differs ? tokens.ink.differs : tokens.ink.linkLit;
    ctx.lineWidth = LINK_LIT_WIDTH_PX;
    ctx.lineCap = stroke === 'dotted' ? 'round' : 'butt';
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }
  paint.report?.links.push({ from: link.from, to: link.to, x1: from.x, y1: from.y, x2: to.x, y2: to.y, lit: litShare, patterned: dash.length > 0 });
  if (!link.differs) return;
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = tokens.ink.differs;
  ctx.fillStyle = tokens.ink.ground;
  ctx.beginPath();
  ctx.arc(mid.x, mid.y, DIFFERS_MARK_RADIUS_PX, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = tokens.ink.differs;
  ctx.font = `${FONT_WEIGHT.strong} ${tokens.titlePx}px ${tokens.fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(DIFFERS_SIGN, mid.x, mid.y + 0.5);
}

/** Traces a node's outline at radius `r` around `at`: a rounded square, a disc or a rounded diamond. */
function traceOutline(ctx: CanvasRenderingContext2D, outline: NodeOutline, at: MapPoint, r: number): void {
  ctx.beginPath();
  if (outline === 'disc') {
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    return;
  }
  if (outline === 'square') {
    const half = r * UNIT_HALF_SIDE_RATIO;
    ctx.roundRect(at.x - half, at.y - half, half * 2, half * 2, r * UNIT_CORNER_RATIO);
    return;
  }
  // The diamond: four tips on the axes, each corner rounded by the same share as the hit test's.
  const { half, corner } = diamondGeometry(r);
  const tip = Math.SQRT2 * half;
  ctx.moveTo(at.x, at.y - tip);
  ctx.arcTo(at.x + tip, at.y, at.x, at.y + tip, corner);
  ctx.arcTo(at.x, at.y + tip, at.x - tip, at.y, corner);
  ctx.arcTo(at.x - tip, at.y, at.x, at.y - tip, corner);
  ctx.arcTo(at.x, at.y - tip, at.x + tip, at.y, corner);
  ctx.closePath();
}

/**
 * A node: its outline in the quiet fill and ring, its type glyph, its not-known stub, then the
 * past-due and selection rings. A dot is the same outline without glyph or stub, in the same inks,
 * so no node reads as special for being small.
 */
function paintNode(paint: OrganizationMapPaint, document: OrganizationMapDocument, at: MapPoint, r: number, dot: boolean): void {
  const { ctx, tokens } = paint;
  const outline = nodeOutline(document.type);
  if (!dot && document.notKnown.length > 0) paintStub(paint, document, at, r);
  traceOutline(ctx, outline, at, r);
  ctx.fillStyle = tokens.ink.nodeFill;
  ctx.fill();
  ctx.strokeStyle = tokens.ink.nodeRing;
  ctx.lineWidth = NODE_RING_WIDTH_PX;
  ctx.stroke();
  const glyph = dot ? null : typeGlyphPath(document.type);
  paint.report?.documents.push({ slug: document.slug, type: document.type, x: at.x, y: at.y, diameterPx: r * 2, glyphPx: dot ? 0 : r * GLYPH_SHARE_OF_RADIUS, titled: false });
  if (glyph) {
    const side = r * GLYPH_SHARE_OF_RADIUS;
    const k = side / GLYPH_UNITS;
    ctx.save();
    ctx.translate(at.x - side / 2, at.y - side / 2);
    ctx.scale(k, k);
    ctx.strokeStyle = tokens.ink.glyph;
    ctx.lineWidth = Math.max(1, GLYPH_STROKE_UNITS * k) / k;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(glyph);
    ctx.restore();
  }
  let ring = r + RING_GAP_PX;
  if (document.pastDue) {
    paintRing(paint, outline, at, ring, tokens.ink.pastDue, SIGNAL_RING_WIDTH_PX);
    ring += RING_GAP_PX + SIGNAL_RING_WIDTH_PX;
  }
  const end = paint.wayLight?.ends;
  if (document.slug === paint.selectedSlug || (end && (end[0] === document.slug || end[1] === document.slug))) paintRing(paint, outline, at, ring, tokens.ink.selectedRing, SELECTED_RING_WIDTH_PX);
  else if (document.slug === paint.keyboardSlug) paintRing(paint, outline, at, ring, tokens.ink.focusRing, SELECTED_RING_WIDTH_PX);
}

function paintRing(paint: OrganizationMapPaint, outline: NodeOutline, at: MapPoint, radius: number, ink: string, width: number): void {
  const { ctx } = paint;
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  traceOutline(ctx, outline, at, radius);
  ctx.stroke();
}

function paintStub(paint: OrganizationMapPaint, document: OrganizationMapDocument, at: MapPoint, r: number): void {
  const { ctx, tokens, view } = paint;
  const angle = paint.stubAngleOf(document.slug);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const ringPx = Math.max(2, tokens.stubRing * view.scale);
  const length = tokens.stubLength * view.scale;
  const end = { x: at.x + dx * (r + length), y: at.y + dy * (r + length) };
  ctx.strokeStyle = tokens.ink.stub;
  ctx.lineWidth = 1;
  ctx.setLineDash(NO_DASH);
  ctx.beginPath();
  ctx.moveTo(at.x + dx * r, at.y + dy * r);
  ctx.lineTo(end.x - dx * ringPx, end.y - dy * ringPx);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(end.x, end.y, ringPx, 0, Math.PI * 2);
  ctx.stroke();
  if (document.notKnown.length > 1) {
    ctx.fillStyle = tokens.ink.stub;
    ctx.font = `${tokens.linkLabelPx}px ${tokens.fontFamily}`;
    ctx.textAlign = dx >= 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(document.notKnown.length), end.x + (dx >= 0 ? 1 : -1) * (ringPx + 3), end.y);
  }
}

type Word =
  | { kind: 'title'; slug: string; step: TitleStep; lines: string[]; box: RoomBox }
  | { kind: 'label'; link: OrganizationMapLink; text: string; at: MapPoint; box: RoomBox };

/**
 * The places a title tries around its mark, best first: below, right, left, above, then the four
 * corners. `x` and `y` say which side of the mark the box sits on (-1, 0 centred, 1).
 */
const TITLE_PLACES: ReadonlyArray<{ x: -1 | 0 | 1; y: -1 | 0 | 1 }> = [
  { x: 0, y: 1 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 },
  { x: 1, y: 1 }, { x: -1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: -1 },
];
/** A corner place sits this share of the reach out on each axis, so it clears a disc's edge. */
const CORNER_SHARE = 0.75;
/** A title that matters (`titleWeight` above 0) tries its places once more, one line farther out. */
const FARTHER_RINGS = 2;

/** The distance from `point` to the segment `a`–`b`, in the same pixels. */
function distanceToSegment(point: MapPoint, a: MapPoint, b: MapPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

/**
 * How much a title matters when room is short: a unit's anchors the picture (3), then a document in
 * the top size step (2), then one that carries a signal, past due, not known or a line whose
 * accounts differ (1), then the rest (0).
 */
export function titleWeight(document: OrganizationMapDocument, differs: ReadonlySet<string>): number {
  if (document.type === 'unit') return 3;
  if (sizeStep(document.degree) === SIZE_STEPS) return 2;
  return document.pastDue || document.notKnown.length > 0 || differs.has(document.slug) ? 1 : 0;
}

/**
 * Titles and the selected node's relation names, through one room (`text-room.ts`). Node outlines
 * and `≠` marks are taken first. The hovered and selected titles are always drawn below their
 * marks; then the relation names, the line nearest the pointer first (without a pointer, the
 * shortest), each at the first of its places along the line that has room; then the selected
 * node's neighbours' titles; then every other title, by `titleWeight`, then the larger size step,
 * then the more lines. Each title tries below, right, left and above its mark, then its corners
 * (a title that matters once more, a line farther out), and only then is left out, so a quieter
 * title gives way. Every word keeps a third of a title's line clear of
 * every other word and every mark but its own. A title's backing is the map's ground, opaque.
 */
function paintWords(
  paint: OrganizationMapPaint,
  screens: ReadonlyMap<string, MapPoint>,
  radiusPx: (document: OrganizationMapDocument) => number,
  litLinks: readonly OrganizationMapLink[],
  dots: boolean,
): void {
  const { ctx, tokens, viewport } = paint;
  const fonts = fontsOf(tokens);
  const labelFont = fonts.label;
  const lineHeight = tokens.titlePx * 1.3;
  const selected = paint.selectedSlug;
  const widths = paint.textWidths ?? new Map<string, number>();
  // A text whose title changed leaves its old key; past a bound the cache starts over.
  if (widths.size > 6 * (paint.documents.length + paint.links.length) + 64) widths.clear();
  const measure = (font: string, text: string) => {
    const key = `${font}\n${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      ctx.font = font;
      width = ctx.measureText(text).width;
      widths.set(key, width);
    }
    return width;
  };
  const way = paint.wayLight ?? null;
  const neighbours = way ? way.documents : new Set(litLinks.map((link) => (link.from === selected ? link.to : link.from)));
  const differs = paint.differsSlugs ?? differingEnds(paint.links);

  const occupied: RoomBox[] = [];
  const reachOf = new Map<string, number>();
  for (const document of paint.documents) {
    const at = screens.get(document.slug);
    if (!at) continue;
    const r = radiusPx(document);
    const reach = outerReach(document, r);
    reachOf.set(document.slug, reach);
    if (onScreen(at, reach, viewport)) occupied.push({ id: document.slug, left: at.x - reach, right: at.x + reach, top: at.y - reach, bottom: at.y + reach });
  }
  // A differing link's mark is a node of its own for the words: none is drawn over it.
  for (const link of paint.links) {
    const from = screens.get(link.from);
    const to = screens.get(link.to);
    if (!link.differs || !from || !to) continue;
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    if (!onScreen(mid, DIFFERS_MARK_RADIUS_PX, viewport)) continue;
    const r = DIFFERS_MARK_RADIUS_PX;
    occupied.push({ id: `differs:${link.from}:${link.to}`, left: mid.x - r, right: mid.x + r, top: mid.y - r, bottom: mid.y + r });
  }
  const room = new TextRoom(viewport, occupied, Math.ceil(lineHeight * WORD_GAP_SHARE));
  const drawn: Word[] = [];

  /** Places a title at the first of its places with room (or below, when forced); `false` when none has. */
  const placeTitle = (document: OrganizationMapDocument, force: boolean): boolean => {
    const at = screens.get(document.slug);
    if (!at) return false;
    const hovered = document.slug === paint.hoveredSlug;
    const step = titleStep(document.type, document.degree);
    const lines = hovered ? [document.title, paint.typeLabel(document.type)] : [shortTitle(document.title)];
    let textWidth = 0;
    for (const line of lines) textWidth = Math.max(textWidth, measure(fonts.title[step], line));
    const width = textWidth + TITLE_PAD_PX * 2;
    const height = lineHeight * lines.length + TITLE_PAD_PX / 2;
    const rings = titleWeight(document, differs) > 0 ? FARTHER_RINGS : 1;
    for (let ring = 0; ring < rings; ring += 1) {
      const reach = (reachOf.get(document.slug) ?? 0) + tokens.titleGapPx + ring * lineHeight;
      for (const place of TITLE_PLACES) {
        const out = place.x !== 0 && place.y !== 0 ? reach * CORNER_SHARE : reach;
        const left = place.x === 0 ? at.x - width / 2 : place.x > 0 ? at.x + out : at.x - out - width;
        const top = place.y === 0 ? at.y - height / 2 : place.y > 0 ? at.y + out : at.y - out - height;
        if (force || room.fits(left, top, left + width, top + height, document.slug)) {
          const box = { id: `title:${document.slug}`, left, top, right: left + width, bottom: top + height };
          room.take(box);
          drawn.push({ kind: 'title', slug: document.slug, step, lines, box });
          return true;
        }
      }
    }
    return false;
  };
  const placeLabel = (link: OrganizationMapLink, index: number): void => {
    const text = paint.relationLabel(link.says);
    const near = screens.get(selected === link.from ? link.from : link.to);
    const far = screens.get(selected === link.from ? link.to : link.from);
    if (!text || !near || !far) return;
    const half = measure(labelFont, text) / 2 + LABEL_PAD_PX;
    const halfHeight = (tokens.linkLabelPx + LABEL_PAD_PX) / 2;
    for (const along of LABEL_PLACES) {
      const x = near.x + (far.x - near.x) * along;
      const y = near.y + (far.y - near.y) * along;
      if (!room.fits(x - half, y - halfHeight, x + half, y + halfHeight)) continue;
      const box = { id: `label:${index}`, left: x - half, top: y - halfHeight, right: x + half, bottom: y + halfHeight };
      room.take(box);
      drawn.push({ kind: 'label', link, text, at: { x, y }, box });
      return;
    }
  };
  // Of two names that would overlap, the line nearer the pointer keeps its own; with no pointer, the shorter.
  const labelOrder = (link: OrganizationMapLink) => {
    const from = screens.get(link.from);
    const to = screens.get(link.to);
    if (!from || !to) return Infinity;
    return paint.pointer ? distanceToSegment(paint.pointer, from, to) : Math.hypot(to.x - from.x, to.y - from.y);
  };

  const isEnd = (slug: string) => way !== null && (way.ends[0] === slug || way.ends[1] === slug);
  const rank = (document: OrganizationMapDocument) =>
    document.slug === paint.hoveredSlug ? 3 : document.slug === selected || isEnd(document.slug) ? 2 : neighbours.has(document.slug) ? 1 : 0;
  const ranked = [...paint.documents].sort(
    (a, b) =>
      rank(b) - rank(a) ||
      titleWeight(b, differs) - titleWeight(a, differs) ||
      sizeStep(b.degree) - sizeStep(a.degree) ||
      b.degree - a.degree ||
      (a.slug < b.slug ? -1 : 1),
  );
  for (const document of ranked) if (rank(document) >= 2) placeTitle(document, true);
  litLinks
    .map((link, index) => ({ link, index, order: labelOrder(link) }))
    .sort((a, b) => a.order - b.order)
    .forEach(({ link, index }) => placeLabel(link, index));
  for (const document of ranked) if (rank(document) === 1) placeTitle(document, false);
  // Far out, where every node is a dot, the rest are not named but the units: they are the map's regions.
  for (const document of ranked) if (rank(document) === 0 && (!dots || document.type === 'unit')) placeTitle(document, false);

  ctx.textAlign = 'center';
  for (const word of drawn) {
    const { box } = word;
    if (word.kind === 'title') {
      const emphasis = paint.emphasisOf(word.slug);
      const strong = word.slug === paint.hoveredSlug || word.slug === selected || isEnd(word.slug);
      ctx.globalAlpha = emphasis;
      ctx.fillStyle = tokens.ink.ground;
      ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
      paint.report?.titles.push({ slug: word.slug, left: box.left, top: box.top, right: box.right, bottom: box.bottom, backingAlpha: ctx.globalAlpha });
      ctx.textBaseline = 'top';
      const x = (box.left + box.right) / 2;
      word.lines.forEach((line, index) => {
        ctx.font = index === 0 ? fonts.title[word.step] : fonts.title.quiet;
        ctx.fillStyle = index > 0 ? tokens.ink.title : strong ? tokens.ink.titleStrong : titleInk(tokens, word.step);
        ctx.fillText(line, x, box.top + TITLE_PAD_PX / 2 + index * lineHeight);
      });
    } else {
      paint.report?.labels.push({ from: word.link.from, to: word.link.to });
      ctx.globalAlpha = LABEL_BACKING_ALPHA;
      ctx.fillStyle = tokens.ink.ground;
      ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
      ctx.globalAlpha = 1;
      ctx.font = labelFont;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = word.link.differs ? tokens.ink.differs : tokens.ink.titleHub;
      ctx.fillText(word.text, word.at.x, word.at.y);
    }
  }
  if (paint.report) {
    for (const entry of paint.report.documents) entry.titled = paint.report.titles.some((title) => title.slug === entry.slug);
  }
}

/** The documents at either end of a line whose accounts differ. O(links). */
export function differingEnds(links: readonly OrganizationMapLink[]): Set<string> {
  const ends = new Set<string>();
  for (const link of links) {
    if (!link.differs) continue;
    ends.add(link.from);
    ends.add(link.to);
  }
  return ends;
}

function titleInk(tokens: OrganizationMapTokens, step: TitleStep): string {
  if (step === 'anchor') return tokens.ink.titleAnchor;
  if (step === 'hub') return tokens.ink.titleHub;
  return tokens.ink.title;
}
