import { FONT_WEIGHT } from '@/shared/ui/tokens/font-weight';

import { GLYPH_STROKE_UNITS, GLYPH_UNITS, typeGlyphPath } from '../lib/type-glyph-paths';
import { controlOf, curvePoint, ROUTE_SAMPLES, type LineRoute } from '../model/line-route';
import { linkStroke, strokeDash } from '../model/link-stroke';
import type { CameraView, Viewport } from '../model/map-camera';
import {
  diamondGeometry,
  nodeOutline,
  outlineExtent,
  sizeStep,
  SIZE_STEPS,
  titleStep,
  UNIT_CORNER_RATIO,
  UNIT_HALF_SIDE_RATIO,
  type NodeOutline,
  type TitleStep,
} from '../model/node-shape';
import type { MapPoint, OrganizationMapDocument, OrganizationMapLink, OrganizationMapTitleSide } from '../model/organization-map-input';
import { TextRoom, type RoomBox } from '../model/text-room';
import {
  CAPTION_WIDTH,
  CHILD_HUB_TITLE_SIZE,
  HUB_TITLE_GAP,
  HUB_TITLE_WIDTH_CAP,
  isTopUnit,
  markRadius,
  markReach,
  MEMBER_TITLE_SIZE,
  TITLE_LINE,
  TITLE_PAD,
  TITLE_WIDTH_CAP,
  TOP_HUB_TITLE_SIZE,
  titleBox,
  titleSideOf,
  titleSize,
  type WorldBox,
} from '../model/title-box';
import type { CaptionSignal } from '../model/unit-places';
import { lightStrength, travelled, wayLinkLit, type WayLight } from '../model/way-light';
import type { OrganizationMapTokens } from './read-organization-map-tokens';

/** A family's pool of light, in world units: an ellipse round its documents, and its hue's index. */
export interface MapPool {
  family: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  hue: number;
}

/** A hub's caption, as words: the counts by type (or the total when those do not fit), then the signals. */
export interface MapCaption {
  counts: string;
  total: string;
  signals: Array<{ kind: CaptionSignal; text: string }>;
}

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
   * Each word's measured width by font and text, kept across frames: a title's font is its world
   * size, drawn under the camera's scale, so a width holds until the fonts load or the text changes.
   */
  textWidths?: Map<string, number>;
  /** Each link's route (`routeLines`), by its index in `links`; a link with none is straight. */
  routes?: readonly LineRoute[];
  /** The family a document stands in (`family` in the answer): a line between two is faint at rest. */
  familyOf?: (slug: string) => string | null | undefined;
  /** The families' pools of light, drawn under everything. */
  pools?: readonly MapPool[];
  /** 0 to 1: how far the pools have come in on arrival. */
  poolsIn?: number;
  /** Each unit's caption words, by slug. */
  captions?: ReadonlyMap<string, MapCaption>;
  /** The relation being drawn: from a document to the pointer or the target, in world units. */
  pending?: { from: MapPoint; to: MapPoint } | null;
  /** The pending line asks for a way rather than a relation: drawn dotted and thin. */
  pendingWay?: boolean;
  /** The answered ways: their lines light hop by hop as the light crosses them, their ends wear the selected ring. */
  wayLight?: WayLight | null;
  /** Kept across frames so a frame allocates no map, box or point of its own. */
  scratch?: PaintScratch;
  /** Filled with what this frame drew, for the testability state; absent in the frame loop. */
  report?: OrganizationMapFrameReport | null;
}

/** What one frame drew, in canvas pixels: read by automation, never by the painter itself. */
export interface OrganizationMapFrameReport {
  /** `titled` when the frame drew the document's title; `reachPx` how far its drawn outline reaches. */
  documents: Array<{ slug: string; type: OrganizationMapDocument['type']; x: number; y: number; diameterPx: number; glyphPx: number; reachPx: number; titled: boolean }>;
  /**
   * `lit` 0 at rest to 1 lit; `patterned` when the frame drew its basis pattern at all; `faint` when
   * drawn in the faint ink at rest; `path` the drawn curve as points `x0, y0, x1, y1, …`.
   */
  links: Array<{ from: string; to: string; x1: number; y1: number; x2: number; y2: number; lit: number; patterned: boolean; faint: boolean; path: number[] }>;
  /** Each drawn word's box: a title by its document (a hub's block with its caption), a line name by its two ends. */
  titles: Array<{ slug: string; left: number; top: number; right: number; bottom: number; backingAlpha: number }>;
  labels: Array<{ from: string; to: string; left: number; top: number; right: number; bottom: number }>;
  /** How far, in canvas pixels, every line keeps from a mark not its own and from every title. */
  clearPx?: number;
}

const LINK_WIDTH_PX = 1;
const LINK_LIT_WIDTH_PX = 1.4;
const NODE_RING_WIDTH_PX = 1;
const SIGNAL_RING_WIDTH_PX = 1.5;
const SELECTED_RING_WIDTH_PX = 2;
const RING_GAP_PX = 3;
const DIFFERS_MARK_RADIUS_PX = 8;
const LABEL_BACKING_ALPHA = 0.86;
const DOT_RADIUS_MIN_PX = 1.6;
/** The glyph's 24-unit box as a share of the radius: Lucide's ink fills about 20 of the 24. */
const GLYPH_SHARE_OF_RADIUS = 1.3;
const LABEL_PAD_PX = 3;
/** The clear room a lit word keeps from every other word and mark, in screen pixels. */
const WORD_GAP_PX = 2;
/**
 * Where along a lit line its name may sit, from the selected document toward the neighbour, best
 * first: the middle, then either side of it. The first that finds room takes the name.
 */
const LABEL_PLACES = [0.5, 0.6, 0.4, 0.7, 0.3, 0.78, 0.22] as const;
/** A node this far outside the viewport is still drawn, so a ring or stub does not pop at the edge. */
const SCREEN_MARGIN_PX = 40;
/** Below this, a line's lit share is not drawn: an eased value never quite reaches 0 on its own. */
const LIT_EPSILON = 0.004;
/**
 * The most lines between two groups a folder rests with drawn. Beyond it those lines are drawn only
 * while one of their ends (or the unit it stands in) is pressed or hovered, or when they carry a
 * disagreement: the picture at rest is the groups, not a web across them.
 */
export const BETWEEN_GROUP_LINES_AT_REST_MAX = 60;
const NO_DASH: number[] = [];
/** The pending way's dots: a round cap on a zero dash, three pixels apart. */
const WAY_PENDING_DASH = [0.01, 4];
/** The travelling light: a core and the soft halo around it, in screen pixels. */
const LIGHT_CORE_PX = 2.75;
const LIGHT_HALO_PX = 7;
const LIGHT_HALO_ALPHA = 0.24;
/** A caption's signal chip, in world units: its padding, the gap before it and its corner. */
const CHIP_PAD = 4;
const CHIP_GAP = 6;
const CHIP_HEIGHT = 14;
export const DIFFERS_SIGN = '≠';
const ELLIPSIS = '…';

const TITLE_WEIGHT: Record<TitleStep, number> = { anchor: FONT_WEIGHT.strong, hub: FONT_WEIGHT.emphasis, quiet: 400 };

interface Fonts {
  /** A member's title by step, at its world size. */
  member: Record<TitleStep, string>;
  topHub: string;
  childHub: string;
  caption: string;
  label: string;
  /** The `≠` in its ring, in screen pixels. */
  sign: string;
  stubCount: string;
}

/** The fonts, built once per token set (read once per mount), so a frame builds no font string. */
const fontsByTokens = new WeakMap<OrganizationMapTokens, Fonts>();

function fontsOf(tokens: OrganizationMapTokens): Fonts {
  let fonts = fontsByTokens.get(tokens);
  if (!fonts) {
    const family = tokens.fontFamily;
    const member = (step: TitleStep) => `${TITLE_WEIGHT[step]} ${MEMBER_TITLE_SIZE}px ${family}`;
    fonts = {
      member: { anchor: member('anchor'), hub: member('hub'), quiet: member('quiet') },
      topHub: `${FONT_WEIGHT.strong} ${TOP_HUB_TITLE_SIZE}px ${family}`,
      childHub: `${FONT_WEIGHT.strong} ${CHILD_HUB_TITLE_SIZE}px ${family}`,
      caption: `400 ${MEMBER_TITLE_SIZE}px ${family}`,
      label: `${tokens.linkLabelPx}px ${family}`,
      sign: `${FONT_WEIGHT.strong} ${tokens.titlePx}px ${family}`,
      stubCount: `${tokens.linkLabelPx}px ${family}`,
    };
    fontsByTokens.set(tokens, fonts);
  }
  return fonts;
}

/** A word placed this frame: in world units (`worldScale` 1 at the camera's scale) or screen pixels. */
interface Word {
  kind: 'title' | 'hub' | 'label';
  slug: string;
  document: OrganizationMapDocument | null;
  link: OrganizationMapLink | null;
  text: string;
  /** A member's second line (its type, while hovered). */
  second: string;
  /** A hub's block carries its caption line. */
  caption: boolean;
  font: string;
  ink: string;
  /** Where the words are drawn: their box in screen pixels. */
  box: RoomBox;
  /** Screen pixels per world unit the words are drawn at. */
  k: number;
  alpha: number;
}

/**
 * What a frame reuses: screen points by slug, pooled boxes and words, the room, gradients per
 * token set. One per map; `paintOrganizationMap` makes a throwaway one when none is given.
 */
export class PaintScratch {
  readonly screens = new Map<string, MapPoint>();
  readonly ordered: OrganizationMapLink[] = [];
  readonly byEmphasis: OrganizationMapDocument[] = [];
  readonly ranked: OrganizationMapDocument[] = [];
  readonly named: OrganizationMapLink[] = [];
  readonly seats: OrganizationMapDocument[] = [];
  readonly room = new TextRoom({ width: 0, height: 0 });
  readonly linkIndex = new Map<OrganizationMapLink, number>();
  private readonly boxes: RoomBox[] = [];
  private boxCount = 0;
  private readonly words: Word[] = [];
  wordCount = 0;
  readonly a: MapPoint = { x: 0, y: 0 };
  readonly b: MapPoint = { x: 0, y: 0 };
  readonly c: MapPoint = { x: 0, y: 0 };
  readonly at: MapPoint = { x: 0, y: 0 };
  readonly world: WorldBox = { left: 0, top: 0, right: 0, bottom: 0 };
  gradients: { tokens: OrganizationMapTokens; ctx: CanvasRenderingContext2D; list: CanvasGradient[] } | null = null;
  /** A title cut to its kept width, by font and title. */
  readonly cut = new Map<string, string>();
  /** What one answer gives every frame (`answerFacts`), kept until the documents or links change. */
  answer: AnswerFacts | null = null;

  begin(): void {
    this.boxCount = 0;
    this.wordCount = 0;
  }

  box(id: string, left: number, top: number, right: number, bottom: number, soft = false): RoomBox {
    let box = this.boxes[this.boxCount];
    if (!box) {
      box = { id, left, top, right, bottom };
      this.boxes.push(box);
    }
    this.boxCount += 1;
    box.id = id;
    box.left = left;
    box.top = top;
    box.right = right;
    box.bottom = bottom;
    box.soft = soft;
    return box;
  }

  word(): Word {
    let word = this.words[this.wordCount];
    if (!word) {
      word = { kind: 'title', slug: '', document: null, link: null, text: '', second: '', caption: false, font: '', ink: '', box: { id: '', left: 0, top: 0, right: 0, bottom: 0 }, k: 1, alpha: 1 };
      this.words.push(word);
    }
    this.wordCount += 1;
    return word;
  }

  wordAt(index: number): Word {
    return this.words[index];
  }
}

export function paintOrganizationMap(paint: OrganizationMapPaint): void {
  const { ctx, viewport, dpr, tokens, view } = paint;
  const scratch = paint.scratch ?? new PaintScratch();
  scratch.begin();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  const screens = scratch.screens;
  for (const document of paint.documents) {
    const position = paint.positionOf(document.slug);
    if (!position) {
      screens.delete(document.slug);
      continue;
    }
    let at = screens.get(document.slug);
    if (!at) {
      at = { x: 0, y: 0 };
      screens.set(document.slug, at);
    }
    at.x = (position.x - view.x) * view.scale + viewport.width / 2;
    at.y = (position.y - view.y) * view.scale + viewport.height / 2;
  }
  if (screens.size > paint.documents.length * 2 + 16) screens.clear();
  if (paint.report) paint.report.clearPx = tokens.lineClear * view.scale;

  paintPools(paint, scratch);

  // Every node turns to a dot at the same zoom, decided by the least radius, never by a node's own.
  const dots = isDotZoom(view.scale, tokens);
  const way = paint.wayLight ?? null;
  const lineLitOf = paint.lineLitOf ?? ((slug: string) => (slug === paint.selectedSlug ? 1 : 0));
  const litOf = (link: OrganizationMapLink) => Math.max(lineLitOf(link.from), lineLitOf(link.to), way ? wayLinkLit(way, link) : 0);
  const ordered = scratch.ordered;
  ordered.length = 0;
  scratch.linkIndex.clear();
  paint.links.forEach((link, index) => {
    ordered.push(link);
    scratch.linkIndex.set(link, index);
  });
  ordered.sort((a, b) => litOf(a) - litOf(b));
  const resting = answerFacts(paint, scratch);
  const selected = paint.selectedSlug;
  const selectedUnit = selected !== null && resting.hidden && paint.documents.some((document) => document.slug === selected && document.type === 'unit') ? selected : null;
  for (const link of ordered) {
    let shown = 1;
    if (resting.hidden?.has(link)) {
      // A line between groups shows as far as an end lights, the way crosses it, or its unit is pressed.
      const unitLit = selectedUnit !== null && (resting.homes.get(link.from) === selectedUnit || resting.homes.get(link.to) === selectedUnit) ? lineLitOf(selectedUnit) : 0;
      shown = Math.max(litOf(link), unitLit);
      if (shown < LIT_EPSILON) continue;
    }
    paintLink(paint, scratch, link, litOf(link), shown);
  }
  if (paint.pending) paintPendingLine(paint, paint.pending);
  if (way) paintWayLight(paint, scratch, way);

  const byEmphasis = scratch.byEmphasis;
  byEmphasis.length = 0;
  for (const document of paint.documents) byEmphasis.push(document);
  byEmphasis.sort((a, b) => paint.emphasisOf(a.slug) - paint.emphasisOf(b.slug) || Number(a.slug === paint.selectedSlug) - Number(b.slug === paint.selectedSlug));
  for (const document of byEmphasis) {
    const at = screens.get(document.slug);
    if (!at) continue;
    const r = drawnRadius(document, paint, dots);
    if (!onScreen(at, r, viewport)) continue;
    ctx.globalAlpha = paint.emphasisOf(document.slug);
    paintNode(paint, document, at, r, dots);
  }

  const named = scratch.named;
  named.length = 0;
  for (const link of paint.links) {
    if (way ? wayLinkLit(way, link) >= 0.5 : selected !== null && (link.from === selected || link.to === selected)) named.push(link);
  }
  paintWords(paint, scratch, named, dots);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
}

function drawnRadius(document: OrganizationMapDocument, paint: OrganizationMapPaint, dots: boolean): number {
  const r = markRadius(document, paint.tokens) * paint.view.scale;
  return dots ? Math.max(DOT_RADIUS_MIN_PX, r) : r;
}

/** The gradient of each pool hue, from its alpha at the centre to nothing at the rim, kept per token set. */
function poolGradients(paint: OrganizationMapPaint, scratch: PaintScratch): CanvasGradient[] {
  const { ctx, tokens } = paint;
  const kept = scratch.gradients;
  if (kept && kept.tokens === tokens && kept.ctx === ctx) return kept.list;
  const list = tokens.pools.map((hue) => {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, withAlpha(hue, 1));
    gradient.addColorStop(0.55, withAlpha(hue, 0.6));
    gradient.addColorStop(1, withAlpha(hue, 0));
    return gradient;
  });
  scratch.gradients = { tokens, ctx, list };
  return list;
}

/** A functional colour (`oklch(…)`, `rgb(…)`) with an alpha; anything else as it is. */
function withAlpha(colour: string, alpha: number): string {
  const open = colour.indexOf('(');
  if (open < 0 || !colour.endsWith(')') || colour.includes('/')) return colour;
  return `${colour.slice(0, -1)} / ${alpha})`;
}

/**
 * Each family's pool: one soft radial light under its documents, an ellipse in world units drawn
 * through the camera's transform, so a frame builds no gradient. Under reduced transparency, a flat
 * opaque tint of the same shape.
 */
function paintPools(paint: OrganizationMapPaint, scratch: PaintScratch): void {
  const pools = paint.pools;
  if (!pools || pools.length === 0) return;
  const { ctx, tokens, view, viewport, dpr } = paint;
  const strength = paint.poolsIn ?? 1;
  if (strength <= 0) return;
  const gradients = tokens.poolSolid ? null : poolGradients(paint, scratch);
  for (const pool of pools) {
    const cx = (pool.cx - view.x) * view.scale + viewport.width / 2;
    const cy = (pool.cy - view.y) * view.scale + viewport.height / 2;
    const rx = pool.rx * view.scale;
    const ry = pool.ry * view.scale;
    if (cx + rx < 0 || cx - rx > viewport.width || cy + ry < 0 || cy - ry > viewport.height || rx < 1 || ry < 1) continue;
    if (gradients) {
      ctx.setTransform(dpr * rx, 0, 0, dpr * ry, dpr * cx, dpr * cy);
      ctx.globalAlpha = tokens.poolAlpha * strength;
      ctx.fillStyle = gradients[pool.hue % gradients.length];
      ctx.fillRect(-1, -1, 2, 2);
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = strength;
      ctx.fillStyle = tokens.poolFlats[pool.hue % tokens.poolFlats.length];
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
}

/** The relation being drawn: one lit line, under the nodes so it leaves from the ring's edge. */
function paintPendingLine(paint: OrganizationMapPaint, pending: { from: MapPoint; to: MapPoint }): void {
  const { ctx, tokens, view, viewport } = paint;
  ctx.globalAlpha = 1;
  ctx.strokeStyle = tokens.ink.selectedRing;
  ctx.lineWidth = paint.pendingWay ? LINK_LIT_WIDTH_PX : SELECTED_RING_WIDTH_PX;
  ctx.lineCap = 'round';
  ctx.setLineDash(paint.pendingWay ? WAY_PENDING_DASH : NO_DASH);
  ctx.beginPath();
  ctx.moveTo((pending.from.x - view.x) * view.scale + viewport.width / 2, (pending.from.y - view.y) * view.scale + viewport.height / 2);
  ctx.lineTo((pending.to.x - view.x) * view.scale + viewport.width / 2, (pending.to.y - view.y) * view.scale + viewport.height / 2);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
}

/** The screen control point of `link`, its ends at `from` and `to` on screen, into `scratch.c`. */
function screenControl(paint: OrganizationMapPaint, scratch: PaintScratch, link: OrganizationMapLink, from: MapPoint, to: MapPoint): MapPoint {
  const index = scratch.linkIndex.get(link);
  const route = index === undefined ? undefined : paint.routes?.[index];
  if (!route) {
    scratch.c.x = (from.x + to.x) / 2;
    scratch.c.y = (from.y + to.y) / 2;
    return scratch.c;
  }
  return controlOf(from, to, route, scratch.c);
}

/**
 * The light on the ways: one point per distinct hop the ways take at this step, where the light has
 * got to along its curve; after it arrives it rests at the far end and fades. Under the nodes, so
 * it leaves one mark and enters the next.
 */
function paintWayLight(paint: OrganizationMapPaint, scratch: PaintScratch, way: WayLight): void {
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
    const from = scratch.screens.get(pairs[index][0]);
    const to = scratch.screens.get(pairs[index][1]);
    if (!from || !to) continue;
    const link = way.links.find((candidate) => (candidate.from === pairs[index][0] && candidate.to === pairs[index][1]) || (candidate.from === pairs[index][1] && candidate.to === pairs[index][0]));
    const c = link ? screenControl(paint, scratch, link, scratch.screens.get(link.from)!, scratch.screens.get(link.to)!) : null;
    const point = scratch.at;
    if (c && link) {
      const forward = link.from === pairs[index][0];
      curvePoint(scratch.screens.get(link.from)!, c, scratch.screens.get(link.to)!, forward ? share : 1 - share, point);
    } else {
      point.x = from.x + (to.x - from.x) * share;
      point.y = from.y + (to.y - from.y) * share;
    }
    ctx.globalAlpha = strength * LIGHT_HALO_ALPHA;
    ctx.beginPath();
    ctx.arc(point.x, point.y, LIGHT_HALO_PX, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = strength;
    ctx.beginPath();
    ctx.arc(point.x, point.y, LIGHT_CORE_PX, 0, Math.PI * 2);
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

function traceCurve(ctx: CanvasRenderingContext2D, from: MapPoint, c: MapPoint, to: MapPoint): void {
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo(c.x, c.y, to.x, to.y);
}

/**
 * A line: one quadratic curve along its route. At rest (`lit` 0) a thin solid stroke, in the line
 * ink inside one family and the faint ink between two; lit (1) its basis pattern (seen solid,
 * written dashed, said dotted) in the lit ink and width. Between, the two strokes cross-fade, so
 * the pattern arrives and leaves without a snap. A line whose accounts differ keeps the differ ink
 * and its `≠` mark, at the curve's middle, at rest and lit alike.
 */
function paintLink(paint: OrganizationMapPaint, scratch: PaintScratch, link: OrganizationMapLink, lit: number, shown = 1): void {
  const { ctx, tokens, viewport } = paint;
  const from = scratch.screens.get(link.from);
  const to = scratch.screens.get(link.to);
  if (!from || !to) return;
  const c = screenControl(paint, scratch, link, from, to);
  const left = Math.min(from.x, to.x, c.x);
  const right = Math.max(from.x, to.x, c.x);
  const top = Math.min(from.y, to.y, c.y);
  const bottom = Math.max(from.y, to.y, c.y);
  if (right < -SCREEN_MARGIN_PX || left > viewport.width + SCREEN_MARGIN_PX || bottom < -SCREEN_MARGIN_PX || top > viewport.height + SCREEN_MARGIN_PX) return;
  const alpha = Math.min(paint.emphasisOf(link.from), paint.emphasisOf(link.to)) * shown;
  const stroke = linkStroke(link.bases);
  const litShare = lit < LIT_EPSILON ? 0 : lit > 1 - LIT_EPSILON ? 1 : lit;
  const faint = !link.differs && isFaintAtRest(paint, link);
  if (litShare < 1) {
    ctx.globalAlpha = alpha * (1 - litShare);
    ctx.strokeStyle = link.differs ? tokens.ink.differs : faint ? tokens.ink.linkFaint : tokens.ink.link;
    ctx.lineWidth = LINK_WIDTH_PX;
    ctx.lineCap = 'butt';
    ctx.setLineDash(NO_DASH);
    traceCurve(ctx, from, c, to);
    ctx.stroke();
  }
  const dash = litShare > 0 ? strokeDash(stroke, LINK_LIT_WIDTH_PX) : NO_DASH;
  if (litShare > 0) {
    ctx.globalAlpha = alpha * litShare;
    ctx.strokeStyle = link.differs ? tokens.ink.differs : tokens.ink.linkLit;
    ctx.lineWidth = LINK_LIT_WIDTH_PX;
    ctx.lineCap = stroke === 'dotted' ? 'round' : 'butt';
    ctx.setLineDash(dash);
    traceCurve(ctx, from, c, to);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }
  if (paint.report) {
    const path: number[] = [];
    const point = { x: 0, y: 0 };
    for (let index = 0; index <= ROUTE_SAMPLES; index += 1) {
      curvePoint(from, c, to, index / ROUTE_SAMPLES, point);
      path.push(point.x, point.y);
    }
    paint.report.links.push({ from: link.from, to: link.to, x1: from.x, y1: from.y, x2: to.x, y2: to.y, lit: litShare, patterned: dash.length > 0, faint: faint && litShare === 0, path });
  }
  if (!link.differs) return;
  const mid = curvePoint(from, c, to, 0.5, scratch.at);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = tokens.ink.differs;
  ctx.fillStyle = tokens.ink.ground;
  ctx.beginPath();
  ctx.arc(mid.x, mid.y, DIFFERS_MARK_RADIUS_PX, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = tokens.ink.differs;
  ctx.font = fontsOf(tokens).sign;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(DIFFERS_SIGN, mid.x, mid.y + 0.5);
}

interface AnswerFacts {
  documents: readonly OrganizationMapDocument[];
  links: readonly OrganizationMapLink[];
  /** The lines between groups that rest undrawn, or `null` when every line rests drawn. */
  hidden: ReadonlySet<OrganizationMapLink> | null;
  homes: ReadonlyMap<string, string | null>;
  /** Each seat (a document other than a unit that is its loose group's hub) by its members' count. */
  seats: ReadonlyMap<string, number>;
}

/**
 * What one answer gives every frame. Which lines between two groups rest undrawn: none while the
 * folder has at most `BETWEEN_GROUP_LINES_AT_REST_MAX` of them, else every one that carries no
 * disagreement. A line is inside a group only when both ends name the same `group` (the layout's
 * answer); a document in no group shares one with nobody. And the seats: a loose group is named
 * by its hub (`group` equal to its own slug), so a seat's members are the others naming it.
 * Kept until the documents or links change. O(n + L).
 */
function answerFacts(paint: OrganizationMapPaint, scratch: PaintScratch): AnswerFacts {
  const kept = scratch.answer;
  if (kept && kept.documents === paint.documents && kept.links === paint.links) return kept;
  const groups = new Map<string, string | null>();
  const homes = new Map<string, string | null>();
  const sizes = new Map<string, number>();
  for (const document of paint.documents) {
    const group = document.group ?? null;
    groups.set(document.slug, group);
    homes.set(document.slug, document.home);
    if (group !== null && group !== document.slug) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  }
  const seats = new Map<string, number>();
  for (const document of paint.documents) {
    if (document.type !== 'unit' && document.group === document.slug) seats.set(document.slug, sizes.get(document.slug) ?? 0);
  }
  const between = paint.links.filter((link) => {
    const from = groups.get(link.from) ?? null;
    return from === null || from !== (groups.get(link.to) ?? null);
  });
  const hidden = between.length > BETWEEN_GROUP_LINES_AT_REST_MAX ? new Set(between.filter((link) => !link.differs)) : null;
  scratch.answer = { documents: paint.documents, links: paint.links, hidden, homes, seats };
  return scratch.answer;
}

function isFaintAtRest(paint: OrganizationMapPaint, link: OrganizationMapLink): boolean {
  const familyOf = paint.familyOf;
  if (!familyOf) return false;
  const from = familyOf(link.from);
  return !from || from !== familyOf(link.to);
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
  paint.report?.documents.push({ slug: document.slug, type: document.type, x: at.x, y: at.y, diameterPx: r * 2, glyphPx: dot ? 0 : r * GLYPH_SHARE_OF_RADIUS, reachPx: outerReach(document, r), titled: false });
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
  const endX = at.x + dx * (r + length);
  const endY = at.y + dy * (r + length);
  ctx.strokeStyle = tokens.ink.stub;
  ctx.lineWidth = 1;
  ctx.setLineDash(NO_DASH);
  ctx.beginPath();
  ctx.moveTo(at.x + dx * r, at.y + dy * r);
  ctx.lineTo(endX - dx * ringPx, endY - dy * ringPx);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(endX, endY, ringPx, 0, Math.PI * 2);
  ctx.stroke();
  if (document.notKnown.length > 1) {
    ctx.fillStyle = tokens.ink.stub;
    ctx.font = fontsOf(tokens).stubCount;
    ctx.textAlign = dx >= 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(document.notKnown.length), endX + (dx >= 0 ? 1 : -1) * (ringPx + 3), endY);
  }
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

/** The sides a lit title tries, its own first: then right, left, under and over its mark. */
const LIT_SIDES: ReadonlyArray<OrganizationMapTitleSide | 'above'> = ['right', 'left', 'below', 'above'];

/**
 * Titles, captions and the lit lines' relation names, through one room (`text-room.ts`).
 *
 * A title is drawn in the box the layout kept for it (`title-box.ts`), at its world size under the
 * camera's scale, so the lines routed clear of that box stay clear. At rest every title the zoom
 * draws at least `titleMinPx` tall is drawn; below it only the units keep their names, at that
 * size. A unit's block is its name over one caption line, the counts by type or, when those do not
 * fit the block, the total, then its signals as chips.
 *
 * Lit (a pressed document, or the ways): every lit document's title is drawn, at least `titleMinPx`
 * tall, and the receded give way. The lit lines are taken first as soft boxes along their curves,
 * so a lit title moves clear of them: it tries its own side, then right, left, under and over its
 * mark, and only then is forced onto its own side. Then each lit line's name, centred on its curve
 * at the first of its places with room, touching no title and no mark; the line nearer the pointer
 * first, else the shorter. Then the receded titles where room is left.
 */
function paintWords(paint: OrganizationMapPaint, scratch: PaintScratch, litLinks: readonly OrganizationMapLink[], dots: boolean): void {
  const { ctx, tokens, viewport, view, dpr } = paint;
  const fonts = fontsOf(tokens);
  const selected = paint.selectedSlug;
  const widths = paint.textWidths ?? new Map<string, number>();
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
  /** A title cut with an ellipsis to the width the layout kept for it, at its world font. */
  const cutTitle = (font: string, title: string, cap: number) => {
    if (measure(font, title) + TITLE_PAD * 2 <= cap) return title;
    const key = `${font}\n${cap}\n${title}`;
    let cut = scratch.cut.get(key);
    if (cut === undefined) {
      const characters = Array.from(title);
      let count = characters.length - 1;
      while (count > 1 && measure(font, characters.slice(0, count).join('').trimEnd() + ELLIPSIS) + TITLE_PAD * 2 > cap) count -= 1;
      cut = characters.slice(0, count).join('').trimEnd() + ELLIPSIS;
      if (scratch.cut.size > 4 * paint.documents.length + 64) scratch.cut.clear();
      scratch.cut.set(key, cut);
    }
    return cut;
  };
  const way = paint.wayLight ?? null;
  const lit = way !== null || selected !== null;
  const isEnd = (slug: string) => way !== null && (way.ends[0] === slug || way.ends[1] === slug);
  const isLitDocument = (slug: string) => (way ? way.documents.has(slug) : slug === selected || litLinks.some((link) => link.from === slug || link.to === slug));
  const room = scratch.room;
  room.reset(viewport, WORD_GAP_PX);
  const seats = answerFacts(paint, scratch).seats;
  const k = view.scale;
  const memberLegible = MEMBER_TITLE_SIZE * k >= tokens.titleMinPx;
  const toScreenX = (x: number) => (x - view.x) * k + viewport.width / 2;
  const toScreenY = (y: number) => (y - view.y) * k + viewport.height / 2;

  // Every mark on screen is taken first: no word is drawn over a node.
  for (const document of paint.documents) {
    const at = scratch.screens.get(document.slug);
    if (!at) continue;
    const reach = outerReach(document, drawnRadius(document, paint, dots));
    if (onScreen(at, reach, viewport)) room.take(scratch.box(document.slug, at.x - reach, at.y - reach, at.x + reach, at.y + reach));
  }
  // A differing line's mark is a node of its own for the words.
  for (const link of paint.links) {
    if (!link.differs) continue;
    const from = scratch.screens.get(link.from);
    const to = scratch.screens.get(link.to);
    if (!from || !to) continue;
    const mid = curvePoint(from, screenControl(paint, scratch, link, from, to), to, 0.5, scratch.at);
    if (!onScreen(mid, DIFFERS_MARK_RADIUS_PX, viewport)) continue;
    const r = DIFFERS_MARK_RADIUS_PX;
    room.take(scratch.box(`differs:${scratch.linkIndex.get(link)}`, mid.x - r, mid.y - r, mid.x + r, mid.y + r));
  }
  // Lit lines are soft: a lit title keeps clear of them, a line's own name sits on them.
  if (lit) {
    for (const link of litLinks) {
      const from = scratch.screens.get(link.from);
      const to = scratch.screens.get(link.to);
      if (!from || !to) continue;
      const c = screenControl(paint, scratch, link, from, to);
      let ax = from.x;
      let ay = from.y;
      for (let index = 1; index <= ROUTE_SAMPLES; index += 1) {
        const point = curvePoint(from, c, to, index / ROUTE_SAMPLES, scratch.at);
        room.take(scratch.box(`line:${link.from}`, Math.min(ax, point.x) - 1, Math.min(ay, point.y) - 1, Math.max(ax, point.x) + 1, Math.max(ay, point.y) + 1, true));
        ax = point.x;
        ay = point.y;
      }
    }
  }

  /**
   * Places a document's title (a unit's block: name and caption). `force` takes its own side even
   * without room; `moveClear` tries the other sides first; `alpha` its ink's strength.
   */
  const placeTitle = (document: OrganizationMapDocument, force: boolean, moveClear: boolean, alpha: number): boolean => {
    const position = paint.positionOf(document.slug);
    const at = scratch.screens.get(document.slug);
    if (!position || !at) return false;
    const unit = document.type === 'unit';
    const seat = !unit && seats.has(document.slug);
    const hovered = document.slug === paint.hoveredSlug;
    const strong = hovered || document.slug === selected || isEnd(document.slug);
    const worldSize = titleSize(document);
    // Drawn at the layout's size under the camera's scale; a lit, unit or seat title at least legible.
    const kText = Math.max(k, lit || unit || seat || hovered ? tokens.titleMinPx / worldSize : 0);
    // A seat's name is one step under a unit's: the member hub step's weight and ink.
    const step = seat ? 'hub' : titleStep(document.type, document.degree);
    const font = unit ? (isTopUnit(document) ? fonts.topHub : fonts.childHub) : fonts.member[step];
    const text = cutTitle(font, document.title, unit ? HUB_TITLE_WIDTH_CAP : TITLE_WIDTH_CAP);
    const textWidth = measure(font, text) + TITLE_PAD * 2;
    const captionShown = unit && MEMBER_TITLE_SIZE * kText >= tokens.titleMinPx && paint.captions?.has(document.slug);
    const second = hovered && !unit ? paint.typeLabel(document.type) : '';
    const width = unit ? Math.max(textWidth, captionShown ? CAPTION_WIDTH : 0) : Math.max(textWidth, second ? measure(fonts.member.quiet, second) + TITLE_PAD * 2 : 0);
    const height = unit ? worldSize + (captionShown ? HUB_TITLE_GAP + TITLE_LINE : 0) : TITLE_LINE * (second ? 2 : 1);
    const reachWorld = markReach(document, markRadius(document, tokens));
    const own = titleSideOf(document);
    const tries = moveClear ? LIT_SIDES.length + 1 : 1;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const side = attempt === 0 ? own : LIT_SIDES[attempt - 1];
      if (attempt > 0 && side === own) continue;
      const box = scratch.world;
      if (side === 'above') {
        box.left = position.x - width / 2;
        box.right = position.x + width / 2;
        box.bottom = position.y - reachWorld - 5;
        box.top = box.bottom - height;
      } else titleBox(position, reachWorld, width, height, side, box);
      // The box on screen: its words at `kText`, grown from the mark's side when larger than the layout's.
      const growX = (box.right - box.left) * (kText - k);
      const growY = (box.bottom - box.top) * (kText - k);
      let left = toScreenX(box.left);
      let top = toScreenY(box.top);
      let right = toScreenX(box.right);
      let bottom = toScreenY(box.bottom);
      if (side === 'right') right += growX;
      else if (side === 'left') left -= growX;
      else if (side === 'below') {
        left -= growX / 2;
        right += growX / 2;
        bottom += growY;
      } else {
        left -= growX / 2;
        right += growX / 2;
        top -= growY;
      }
      if (side === 'right' || side === 'left') {
        top -= growY / 2;
        bottom += growY / 2;
      }
      if (!(force && attempt === 0 && !moveClear) && !room.fits(left, top, right, bottom, document.slug)) continue;
      const taken = scratch.box(`title:${document.slug}`, left, top, right, bottom);
      room.take(taken);
      const word = scratch.word();
      word.kind = unit ? 'hub' : 'title';
      word.slug = document.slug;
      word.document = document;
      word.link = null;
      word.text = text;
      word.second = unit ? '' : second;
      word.caption = Boolean(captionShown);
      word.font = font;
      word.ink = strong ? tokens.ink.titleStrong : titleInk(tokens, step);
      word.box = taken;
      word.k = kText;
      word.alpha = alpha;
      return true;
    }
    if (force && moveClear) return placeTitle(document, true, false, alpha);
    return false;
  };

  const placeLabel = (link: OrganizationMapLink): void => {
    const text = paint.relationLabel(link.says);
    const from = scratch.screens.get(link.from);
    const to = scratch.screens.get(link.to);
    if (!text || !from || !to) return;
    const c = screenControl(paint, scratch, link, from, to);
    const nearFrom = selected === link.from || !selected;
    const half = measure(fonts.label, text) / 2 + LABEL_PAD_PX;
    const halfHeight = (tokens.linkLabelPx + LABEL_PAD_PX) / 2;
    for (const along of LABEL_PLACES) {
      const point = curvePoint(from, c, to, nearFrom ? along : 1 - along, scratch.at);
      const x = point.x;
      const y = point.y;
      if (!room.fits(x - half, y - halfHeight, x + half, y + halfHeight, undefined, true)) continue;
      const taken = scratch.box(`label:${scratch.linkIndex.get(link)}`, x - half, y - halfHeight, x + half, y + halfHeight);
      room.take(taken);
      const word = scratch.word();
      word.kind = 'label';
      word.slug = '';
      word.document = null;
      word.link = link;
      word.text = text;
      word.second = '';
      word.caption = false;
      word.font = fonts.label;
      word.ink = link.differs ? tokens.ink.differs : tokens.ink.titleHub;
      word.box = taken;
      word.k = 1;
      word.alpha = 1;
      return;
    }
  };
  const labelOrder = (link: OrganizationMapLink) => {
    const from = scratch.screens.get(link.from);
    const to = scratch.screens.get(link.to);
    if (!from || !to) return Infinity;
    return paint.pointer ? Math.hypot(paint.pointer.x - (from.x + to.x) / 2, paint.pointer.y - (from.y + to.y) / 2) : Math.hypot(to.x - from.x, to.y - from.y);
  };

  const differs = paint.differsSlugs ?? differingEnds(paint.links);
  const ranked = scratch.ranked;
  const seatOrder = scratch.seats;
  seatOrder.length = 0;
  ranked.length = 0;
  for (const document of paint.documents) ranked.push(document);
  const rank = (document: OrganizationMapDocument) =>
    document.slug === paint.hoveredSlug ? 3 : document.slug === selected || isEnd(document.slug) ? 2 : lit && isLitDocument(document.slug) ? 1 : 0;
  ranked.sort((a, b) => rank(b) - rank(a) || titleWeight(b, differs) - titleWeight(a, differs) || b.degree - a.degree || (a.slug < b.slug ? -1 : 1));

  for (const document of ranked) if (rank(document) >= 2) placeTitle(document, true, lit, 1);
  for (const document of ranked) if (rank(document) === 1) placeTitle(document, true, true, 1);
  if (lit) {
    const order = litLinks.slice().sort((a, b) => labelOrder(a) - labelOrder(b));
    for (const link of order) placeLabel(link);
  }
  const restAlpha = (document: OrganizationMapDocument) => (lit ? paint.emphasisOf(document.slug) : 1);
  // At rest a title sits in the room the layout kept; receded, it gives way to what is lit. The
  // units' names first, then the seats' at any zoom, most members first, each only where it
  // covers no name or mark already drawn, then the members' titles while legible.
  for (const document of ranked) {
    if (rank(document) !== 0) continue;
    if (document.type === 'unit') placeTitle(document, !lit, false, restAlpha(document));
    else if (seats.has(document.slug)) seatOrder.push(document);
  }
  seatOrder.sort((a, b) => (seats.get(b.slug) ?? 0) - (seats.get(a.slug) ?? 0) || (a.slug < b.slug ? -1 : 1));
  for (const document of seatOrder) placeTitle(document, false, false, restAlpha(document));
  for (const document of ranked) {
    if (rank(document) !== 0 || document.type === 'unit' || seats.has(document.slug)) continue;
    if (dots || !memberLegible) continue;
    placeTitle(document, false, false, restAlpha(document));
  }

  for (let index = 0; index < scratch.wordCount; index += 1) {
    const word = scratch.wordAt(index);
    const { box } = word;
    if (word.kind === 'label') {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint.report?.labels.push({ from: word.link!.from, to: word.link!.to, left: box.left, top: box.top, right: box.right, bottom: box.bottom });
      ctx.globalAlpha = LABEL_BACKING_ALPHA;
      ctx.fillStyle = tokens.ink.ground;
      ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
      ctx.globalAlpha = 1;
      ctx.font = word.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = word.ink;
      ctx.fillText(word.text, (box.left + box.right) / 2, (box.top + box.bottom) / 2);
      continue;
    }
    const document = word.document!;
    const emphasis = Math.min(word.alpha, paint.emphasisOf(word.slug));
    paint.report?.titles.push({ slug: word.slug, left: box.left, top: box.top, right: box.right, bottom: box.bottom, backingAlpha: 0 });
    // Words in world units under the scale they are drawn at: the font strings never change.
    ctx.setTransform(dpr * word.k, 0, 0, dpr * word.k, dpr * box.left, dpr * box.top);
    ctx.globalAlpha = emphasis;
    ctx.textBaseline = 'top';
    if (word.kind === 'hub') {
      const blockWidth = (box.right - box.left) / word.k;
      const size = titleSize(document);
      ctx.font = word.font;
      ctx.textAlign = 'center';
      ctx.fillStyle = word.slug === selected || word.slug === paint.hoveredSlug || isEnd(word.slug) ? tokens.ink.titleStrong : tokens.ink.titleAnchor;
      ctx.fillText(word.text, blockWidth / 2, 0);
      if (word.caption) paintCaption(paint, document, blockWidth, size + HUB_TITLE_GAP, measure);
      continue;
    }
    ctx.font = word.font;
    ctx.textAlign = 'left';
    ctx.fillStyle = word.ink;
    const side = titleSideOf(document);
    const width = (box.right - box.left) / word.k;
    const textWidth = measure(word.font, word.text);
    // Beside a mark the words sit against it; under or over it they are centred.
    const x = side === 'left' && box.right <= (scratch.screens.get(word.slug)?.x ?? Infinity) ? width - TITLE_PAD - textWidth : side === 'below' ? (width - textWidth) / 2 : TITLE_PAD;
    ctx.fillText(word.text, x, (TITLE_LINE - MEMBER_TITLE_SIZE) / 2);
    if (word.second) {
      ctx.font = fonts.member.quiet;
      ctx.fillStyle = tokens.ink.title;
      ctx.fillText(word.second, TITLE_PAD, TITLE_LINE + (TITLE_LINE - MEMBER_TITLE_SIZE) / 2);
    }
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (paint.report) {
    for (const entry of paint.report.documents) entry.titled = paint.report.titles.some((title) => title.slug === entry.slug);
  }
}

/**
 * A hub's caption under its name, in world units from the block's top-left: the counts by type, or
 * the total when those and the chips do not fit the block, then each signal as a small chip in its
 * ink (accounts differ amber, past due red, not known the stub's). With no room even for the total,
 * only the chips.
 */
function paintCaption(
  paint: OrganizationMapPaint,
  document: OrganizationMapDocument,
  blockWidth: number,
  top: number,
  measure: (font: string, text: string) => number,
): void {
  const caption = paint.captions?.get(document.slug);
  if (!caption) return;
  const { ctx, tokens } = paint;
  const font = fontsOf(tokens).caption;
  let chipsWidth = 0;
  for (const signal of caption.signals) chipsWidth += CHIP_GAP + measure(font, signal.text) + CHIP_PAD * 2;
  const room = Math.max(blockWidth, CAPTION_WIDTH);
  let counts = caption.counts;
  if (counts && measure(font, counts) + chipsWidth > room) counts = caption.total;
  if (counts && measure(font, counts) + chipsWidth > room) counts = '';
  const countsWidth = counts ? measure(font, counts) : 0;
  const whole = countsWidth + chipsWidth - (counts ? 0 : CHIP_GAP);
  let x = (blockWidth - whole) / 2;
  const middle = top + TITLE_LINE / 2;
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (counts) {
    ctx.fillStyle = tokens.ink.title;
    ctx.fillText(counts, x, middle);
    x += countsWidth + CHIP_GAP;
  }
  for (const signal of caption.signals) {
    const ink = signal.kind === 'differs' ? tokens.ink.differs : signal.kind === 'pastDue' ? tokens.ink.pastDue : tokens.ink.stub;
    const width = measure(font, signal.text) + CHIP_PAD * 2;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, middle - CHIP_HEIGHT / 2, width, CHIP_HEIGHT, CHIP_HEIGHT / 2);
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.fillText(signal.text, x + CHIP_PAD, middle);
    x += width + CHIP_GAP;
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

/**
 * The width, in world units, of the room a document's title takes as drawn: its words at the
 * title's world font plus padding, cut at the kept cap; a hub's block at least a caption wide.
 * Measured once per font and title through `widths`.
 */
export function titleRoomWidth(ctx: CanvasRenderingContext2D, tokens: OrganizationMapTokens, document: OrganizationMapDocument, widths: Map<string, number>): number {
  const fonts = fontsOf(tokens);
  const unit = document.type === 'unit';
  const font = unit ? (isTopUnit(document) ? fonts.topHub : fonts.childHub) : fonts.member[titleStep(document.type, document.degree)];
  const key = `${font}\n${document.title}`;
  let width = widths.get(key);
  if (width === undefined) {
    ctx.font = font;
    width = ctx.measureText(document.title).width;
    widths.set(key, width);
  }
  const room = width + TITLE_PAD * 2;
  return unit ? Math.max(Math.min(room, HUB_TITLE_WIDTH_CAP), CAPTION_WIDTH) : Math.min(room, TITLE_WIDTH_CAP);
}
