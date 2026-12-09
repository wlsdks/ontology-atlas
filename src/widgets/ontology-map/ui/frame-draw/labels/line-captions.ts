import { isDirectionalRelation } from "@/entities/knowledge-graph";

import type { DialFrameMarks } from "../../../dial/frame/marks";
import type { DialFrameResult } from "../../../dial/dial-shapes";
import { lastFocusLines, type DrawnFocusLine } from "../../../flat-graph/frame";
import { measureLabelWidth } from "../../../render/labels";
import { captionNormal, placeRelationCaptions, relationCaptionText, type CaptionReservation, type RelationCaption } from "../../../render/relation-captions";
import type { WorldEdge } from "../../world/topology-world";
import { passState } from "../frame-state";
import type { FrameInputs } from "../frame-begin";
import { CAPTION_HEIGHT_PX, drawRelationCaptions } from "./paint-captions";

/** The captioned relation a focus line stands for: its words, and whether its edge runs from the line's `from`. */
export interface LineCaption { from: string; to: string; label: string; directional: boolean; forward: boolean }

interface CaptionIndex { edges: readonly WorldEdge[]; byPair: Map<string, WorldEdge[]>; byLine: Map<string, LineCaption | null> }

const indexes = new WeakMap<ReadonlyMap<string, string>, CaptionIndex>();
const NO_EDGES: readonly WorldEdge[] = [];
/** A caption stands at its line's middle, so it shows once the line is drawn that far. */
const CAPTION_REACH = 0.5;
/** A line touching the focus, as the classic captions rank one. */
const FOCUS_PRIORITY = 4;

/** The captioned edges by `source>target`, built once per caption map and edge list. O(edges). */
function indexOf(edges: readonly WorldEdge[], captions: ReadonlyMap<string, string>): CaptionIndex {
  const hit = indexes.get(captions);
  if (hit && hit.edges === edges) return hit;
  const byPair = new Map<string, WorldEdge[]>();
  for (const edge of edges) {
    if (edge.id === undefined || !captions.has(edge.id)) continue;
    const pair = `${edge.sourceId}>${edge.targetId}`;
    const list = byPair.get(pair);
    if (list) list.push(edge);
    else byPair.set(pair, [edge]);
  }
  const index = { edges, byPair, byLine: new Map<string, LineCaption | null>() };
  indexes.set(captions, index);
  return index;
}

/**
 * The caption of the Flat focus line keyed `kind:from>to`, null where no captioned edge joins its
 * ends. A symmetric line takes a symmetric relation first and any other line a directed one, each
 * running the line's way first. O(edges between its ends), then O(1) once the line is seen.
 */
export function lineCaptionOf(lineKey: string, edges: readonly WorldEdge[], captions: ReadonlyMap<string, string>): LineCaption | null {
  const index = indexOf(edges, captions);
  const known = index.byLine.get(lineKey);
  if (known !== undefined) return known;
  const colon = lineKey.indexOf(":");
  const arrow = lineKey.indexOf(">", colon + 1);
  const symmetric = lineKey.slice(0, colon) === "relates";
  const from = lineKey.slice(colon + 1, arrow);
  const to = lineKey.slice(arrow + 1);
  const along = index.byPair.get(`${from}>${to}`) ?? NO_EDGES;
  const against = index.byPair.get(`${to}>${from}`) ?? NO_EDGES;
  const fits = (edge: WorldEdge) => isDirectionalRelation(edge.relationType) !== symmetric;
  const edge = along.find(fits) ?? against.find(fits) ?? along[0] ?? against[0];
  const caption = edge === undefined ? null : {
    from, to, label: captions.get(edge.id!)!, directional: isDirectionalRelation(edge.relationType), forward: edge.sourceId === from,
  };
  index.byLine.set(lineKey, caption);
  return caption;
}

/**
 * One caption per drawn focus line that touches `focusId` and stands for a captioned edge, at the
 * line's middle, its arrow the way the edge runs on screen. O(lines).
 */
export function focusLineCaptions(lines: readonly DrawnFocusLine[], focusId: string, captionOf: (lineKey: string) => LineCaption | null): RelationCaption[] {
  const out: RelationCaption[] = [];
  for (const line of lines) {
    if (line.reach < CAPTION_REACH) continue;
    const caption = captionOf(line.key);
    if (caption === null || (caption.from !== focusId && caption.to !== focusId)) continue;
    const { a, c, b } = line.path;
    const source = caption.forward ? a : b;
    const target = caption.forward ? b : a;
    out.push({
      edgeId: line.key, text: relationCaptionText(caption.label, source, target, caption.directional),
      x: (a.x + 2 * c.x + b.x) / 4, y: (a.y + 2 * c.y + b.y) / 4, priority: FOCUS_PRIORITY, normal: captionNormal(source, target),
    });
  }
  return out;
}

const reservations: CaptionReservation[] = [];
const reservationPool: CaptionReservation[] = [];

function reserve(count: number, minX: number, minY: number, maxX: number, maxY: number): void {
  const box = reservationPool[count] ?? (reservationPool[count] = { minX: 0, minY: 0, maxX: 0, maxY: 0 });
  box.minX = minX;
  box.minY = minY;
  box.maxX = maxX;
  box.maxY = maxY;
  reservations[count] = box;
}

/** The boxes of every disc, dot and name the Flat frame drew, which a caption keeps off. O(marks). */
function drawnReservations(marks: DialFrameMarks): readonly CaptionReservation[] {
  let count = 0;
  for (const d of marks.discs) reserve(count++, d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r);
  for (const g of marks.glyphs) reserve(count++, g.x - g.r, g.y - g.r, g.x + g.r, g.y + g.r);
  for (const t of marks.texts) reserve(count++, t.box.minX, t.box.minY, t.box.maxX, t.box.maxY);
  reservations.length = count;
  return reservations;
}

/**
 * While the dock names relations, the Flat frame captions its own focus lines, off its marks and
 * names and inside the free map, the way the classic passes caption their edges.
 */
export function paintFocusLineCaptions(frame: FrameInputs, result: DialFrameResult): void {
  const captions = frame.relationCaptions;
  const focusId = frame.focusedNodeId;
  if (!captions || captions.size === 0 || focusId === null) return;
  const edges = frame.world.edges;
  const candidates = focusLineCaptions(lastFocusLines(), focusId, (key) => lineCaptionOf(key, edges, captions));
  if (candidates.length === 0) return;
  const insets = frame.panelInsets ?? { left: 0, right: 0 };
  const safe = { left: insets.left, right: frame.viewportWidth - insets.right, top: frame.tokens.safeInsetTop, bottom: frame.viewportHeight - frame.tokens.safeInsetBottom };
  const ctx = frame.ctx;
  passState.drawnRelationCaptions = placeRelationCaptions(candidates, drawnReservations(result.marks as DialFrameMarks), safe, (text) => measureLabelWidth(ctx, "capability", text, 1), CAPTION_HEIGHT_PX);
  drawRelationCaptions(ctx, passState.drawnRelationCaptions, frame.tokens);
}
