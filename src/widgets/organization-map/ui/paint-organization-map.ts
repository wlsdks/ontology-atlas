import { GLYPH_STROKE_UNITS, GLYPH_UNITS, typeGlyphPath } from '../lib/type-glyph-paths';
import { linkStroke, strokeDash } from '../model/link-stroke';
import { worldToScreen, type CameraView, type Viewport } from '../model/map-camera';
import { isSquareNode, nodeRadius, UNIT_CORNER_RATIO, UNIT_HALF_SIDE_RATIO } from '../model/node-shape';
import type { MapPoint, OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import { chooseTitles, shortTitle, type TitleBox } from '../model/title-room';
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
  selectedSlug: string | null;
  hoveredSlug: string | null;
  keyboardSlug: string | null;
  /** The angle (radians) a document's not-known stub leaves at. */
  stubAngleOf: (slug: string) => number;
  tokens: OrganizationMapTokens;
  relationLabel: (says: string) => string;
  typeLabel: (type: OrganizationMapDocument['type']) => string;
}

const LINK_WIDTH_PX = 1;
const LINK_LIT_WIDTH_PX = 1.4;
const NODE_RING_WIDTH_PX = 1;
const SIGNAL_RING_WIDTH_PX = 1.5;
const SELECTED_RING_WIDTH_PX = 2;
const RING_GAP_PX = 3;
const DIFFERS_MARK_RADIUS_PX = 8;
/** The ground under a title, so a line crossing it dims rather than cuts the words. */
const TITLE_BACKING_ALPHA = 0.72;
const DOT_RADIUS_MIN_PX = 1.6;
const GLYPH_SHARE_OF_RADIUS = 1.12;
const LABEL_LIFT_PX = 10;
const LABEL_PAD_PX = 3;
export const DIFFERS_SIGN = '≠';

export function paintOrganizationMap(paint: OrganizationMapPaint): void {
  const { ctx, viewport, dpr, tokens } = paint;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  const screen = (slug: string) => {
    const position = paint.positionOf(slug);
    return position ? worldToScreen(paint.view, viewport, position) : null;
  };
  const radiusPx = (document: OrganizationMapDocument) => nodeRadius(document.degree, tokens) * paint.view.scale;
  const isLitLink = (link: OrganizationMapLink) => paint.selectedSlug !== null && (link.from === paint.selectedSlug || link.to === paint.selectedSlug);
  const ordered = [...paint.links].sort((a, b) => Number(isLitLink(a)) - Number(isLitLink(b)));

  for (const link of ordered) {
    const from = screen(link.from);
    const to = screen(link.to);
    if (!from || !to) continue;
    paintLink(paint, link, from, to, isLitLink(link));
  }

  const byEmphasis = [...paint.documents].sort((a, b) => paint.emphasisOf(a.slug) - paint.emphasisOf(b.slug) || Number(a.slug === paint.selectedSlug) - Number(b.slug === paint.selectedSlug));
  for (const document of byEmphasis) {
    const at = screen(document.slug);
    if (!at) continue;
    const r = radiusPx(document);
    if (at.x + r < -40 || at.x - r > viewport.width + 40 || at.y + r < -40 || at.y - r > viewport.height + 40) continue;
    ctx.globalAlpha = paint.emphasisOf(document.slug);
    paintNode(paint, document, at, r);
  }

  paintTitles(paint, screen, radiusPx);
  for (const link of ordered) {
    if (!isLitLink(link)) continue;
    const from = screen(link.from);
    const to = screen(link.to);
    if (from && to) paintLinkLabel(paint, link, from, to);
  }
  ctx.globalAlpha = 1;
}

function paintLink(paint: OrganizationMapPaint, link: OrganizationMapLink, from: MapPoint, to: MapPoint, lit: boolean): void {
  const { ctx, tokens } = paint;
  const width = lit ? LINK_LIT_WIDTH_PX : LINK_WIDTH_PX;
  const stroke = linkStroke(link.bases);
  ctx.globalAlpha = Math.min(paint.emphasisOf(link.from), paint.emphasisOf(link.to));
  ctx.strokeStyle = link.differs ? tokens.ink.differs : lit ? tokens.ink.linkLit : tokens.ink.link;
  ctx.lineWidth = width;
  ctx.lineCap = stroke === 'dotted' ? 'round' : 'butt';
  ctx.setLineDash(strokeDash(stroke, width));
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!link.differs) return;
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  ctx.fillStyle = tokens.ink.ground;
  ctx.beginPath();
  ctx.arc(mid.x, mid.y, DIFFERS_MARK_RADIUS_PX, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = tokens.ink.differs;
  ctx.font = `600 ${tokens.titlePx}px ${tokens.fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(DIFFERS_SIGN, mid.x, mid.y + 0.5);
}

function paintNode(paint: OrganizationMapPaint, document: OrganizationMapDocument, at: MapPoint, r: number): void {
  const { ctx, tokens } = paint;
  const square = isSquareNode(document.type);
  const outline = (radius: number) => {
    ctx.beginPath();
    if (square) {
      const half = radius * UNIT_HALF_SIDE_RATIO;
      ctx.roundRect(at.x - half, at.y - half, half * 2, half * 2, radius * UNIT_CORNER_RATIO);
    } else ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
  };
  if (r < tokens.dotBelowPx) {
    // The dot is the node's own outline filled, so a press lands where the dot is drawn.
    ctx.fillStyle = document.pastDue ? tokens.ink.pastDue : tokens.ink.glyph;
    outline(Math.max(DOT_RADIUS_MIN_PX, r));
    ctx.fill();
    if (document.slug === paint.selectedSlug) paintRing(paint, at, Math.max(DOT_RADIUS_MIN_PX, r) + RING_GAP_PX, square, tokens.ink.selectedRing, SELECTED_RING_WIDTH_PX);
    return;
  }
  if (document.notKnown.length > 0) paintStub(paint, document, at, r);
  outline(r);
  ctx.fillStyle = tokens.ink.nodeFill;
  ctx.fill();
  ctx.strokeStyle = tokens.ink.nodeRing;
  ctx.lineWidth = NODE_RING_WIDTH_PX;
  ctx.stroke();
  const glyph = typeGlyphPath(document.type);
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
    paintRing(paint, at, ring, square, tokens.ink.pastDue, SIGNAL_RING_WIDTH_PX);
    ring += RING_GAP_PX + SIGNAL_RING_WIDTH_PX;
  }
  if (document.slug === paint.selectedSlug) paintRing(paint, at, ring, square, tokens.ink.selectedRing, SELECTED_RING_WIDTH_PX);
  else if (document.slug === paint.keyboardSlug) paintRing(paint, at, ring, square, tokens.ink.focusRing, SELECTED_RING_WIDTH_PX);
}

function paintRing(paint: OrganizationMapPaint, at: MapPoint, radius: number, square: boolean, ink: string, width: number): void {
  const { ctx } = paint;
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.beginPath();
  if (square) {
    const half = radius * UNIT_HALF_SIDE_RATIO + (1 - UNIT_HALF_SIDE_RATIO) * RING_GAP_PX;
    ctx.roundRect(at.x - half, at.y - half, half * 2, half * 2, half * 0.4);
  } else ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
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
  ctx.setLineDash([]);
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

function paintTitles(
  paint: OrganizationMapPaint,
  screen: (slug: string) => MapPoint | null,
  radiusPx: (document: OrganizationMapDocument) => number,
): void {
  const { ctx, tokens, viewport } = paint;
  const font = `${tokens.titlePx}px ${tokens.fontFamily}`;
  ctx.font = font;
  const priority = (document: OrganizationMapDocument) =>
    document.slug === paint.hoveredSlug ? 3 : document.slug === paint.selectedSlug ? 2 : paint.emphasisOf(document.slug) >= 0.999 && paint.selectedSlug ? 1 : 0;
  const ranked = [...paint.documents].sort((a, b) => priority(b) - priority(a) || b.degree - a.degree || (a.slug < b.slug ? -1 : 1));
  const lines = new Map<string, { text: string[]; at: MapPoint }>();
  const boxes: TitleBox[] = [];
  const lineHeight = tokens.titlePx * 1.3;
  for (const document of ranked) {
    const at = screen(document.slug);
    if (!at) continue;
    const r = radiusPx(document);
    const hovered = document.slug === paint.hoveredSlug;
    const text = hovered ? [document.title, paint.typeLabel(document.type)] : [shortTitle(document.title)];
    const width = Math.max(...text.map((line) => ctx.measureText(line).width));
    const top = at.y + Math.max(r, 1.5) + tokens.titleGapPx;
    boxes.push({ slug: document.slug, left: at.x - width / 2 - 2, right: at.x + width / 2 + 2, top, bottom: top + lineHeight * text.length });
    lines.set(document.slug, { text, at: { x: at.x, y: top } });
  }
  const chosen = chooseTitles(boxes, viewport);
  const boxOf = new Map(boxes.map((box) => [box.slug, box]));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const slug of chosen) {
    const entry = lines.get(slug)!;
    const strong = slug === paint.hoveredSlug || slug === paint.selectedSlug;
    const box = boxOf.get(slug)!;
    ctx.globalAlpha = paint.emphasisOf(slug) * TITLE_BACKING_ALPHA;
    ctx.fillStyle = tokens.ink.ground;
    ctx.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    ctx.globalAlpha = paint.emphasisOf(slug);
    entry.text.forEach((line, index) => {
      ctx.font = font;
      ctx.fillStyle = strong && index === 0 ? tokens.ink.titleStrong : tokens.ink.title;
      ctx.fillText(line, entry.at.x, entry.at.y + index * lineHeight);
    });
  }
}

function paintLinkLabel(paint: OrganizationMapPaint, link: OrganizationMapLink, from: MapPoint, to: MapPoint): void {
  const { ctx, tokens } = paint;
  const text = paint.relationLabel(link.says);
  if (!text) return;
  ctx.globalAlpha = 1;
  ctx.font = `${tokens.linkLabelPx}px ${tokens.fontFamily}`;
  const width = ctx.measureText(text).width;
  const x = (from.x + to.x) / 2;
  const y = (from.y + to.y) / 2 - (link.differs ? LABEL_LIFT_PX + 2 : 0);
  ctx.fillStyle = tokens.ink.ground;
  ctx.globalAlpha = 0.86;
  ctx.fillRect(x - width / 2 - LABEL_PAD_PX, y - tokens.linkLabelPx / 2 - LABEL_PAD_PX / 2, width + LABEL_PAD_PX * 2, tokens.linkLabelPx + LABEL_PAD_PX);
  ctx.globalAlpha = 1;
  ctx.fillStyle = link.differs ? tokens.ink.differs : tokens.ink.title;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}
