import { isDirectionalRelation } from "@/entities/knowledge-graph";

import type { DialFrameMarks } from "../../../dial/frame/marks";
import type { DialFrameResult, DialModel } from "../../../dial/dial-shapes";
import { eachDrawnExitTag, lastFocusLines, lastProjectDiscs, type DrawnFocusLine } from "../../../flat-graph/frame";
import { measureLabelWidth } from "../../../render/labels";
import { captionNormal, placeRelationCaptions, relationCaptionText, type CaptionReservation, type RelationCaption } from "../../../render/relation-captions";
import type { TopologyWorld, WorldEdge } from "../../world/topology-world";
import { passState } from "../frame-state";
import type { FrameInputs } from "../frame-begin";
import { CaptionMemory } from "./caption-memory";
import { CAPTION_HEIGHT_PX, drawRelationCaptions } from "./paint-captions";

/** One captioned relation a focus line stands for: its edge, its words, and whether it runs from the line's `from` end. */
export interface LineRelation { edge: WorldEdge; label: string; directional: boolean; forward: boolean }

type DomainOf = ReadonlyMap<string, string | null>;

interface CaptionIndex {
  edges: readonly WorldEdge[];
  domainOf: DomainOf | null;
  /** Captioned edges by `source>target`. */
  byPair: Map<string, WorldEdge[]>;
  /** Captioned `depends_on` edges by the domains their ends resolve to, `fromDomain>toDomain`. */
  byDomains: Map<string, WorldEdge[]>;
  byLine: Map<string, readonly LineRelation[]>;
}

const indexes = new WeakMap<ReadonlyMap<string, string>, CaptionIndex>();
const NO_EDGES: readonly WorldEdge[] = [];
/** A caption stands at its line's middle, so it shows once the line is drawn that far. */
const CAPTION_REACH = 0.5;
/** A caption slides along its line only once that line is drawn whole, so none stands past a growing end. */
const SLIDE_REACH = 1;
/** A line touching the focus, as the classic captions rank one. */
const FOCUS_PRIORITY = 4;
/** The relation a domain line counts. */
const DOMAIN_LINE_RELATION = "depends_on";

function file(into: Map<string, WorldEdge[]>, key: string, edge: WorldEdge): void {
  const list = into.get(key);
  if (list) list.push(edge);
  else into.set(key, [edge]);
}

/** The captioned edges by their ends and by their ends' domains, built once per caption map, edge list and model. O(edges). */
function indexOf(edges: readonly WorldEdge[], captions: ReadonlyMap<string, string>, domainOf: DomainOf | null): CaptionIndex {
  const hit = indexes.get(captions);
  if (hit && hit.edges === edges && hit.domainOf === domainOf) return hit;
  const index: CaptionIndex = { edges, domainOf, byPair: new Map(), byDomains: new Map(), byLine: new Map() };
  for (const edge of edges) {
    if (edge.id === undefined || !captions.has(edge.id)) continue;
    file(index.byPair, `${edge.sourceId}>${edge.targetId}`, edge);
    if (edge.relationType !== DOMAIN_LINE_RELATION || domainOf === null) continue;
    const from = domainOf.get(edge.sourceId);
    const to = domainOf.get(edge.targetId);
    if (from && to && from !== to) file(index.byDomains, `${from}>${to}`, edge);
  }
  indexes.set(captions, index);
  return index;
}

const isDomain = (domainOf: DomainOf | null, id: string) => domainOf?.get(id) === id;

/**
 * The captioned relations the Flat focus line `kind:from>to` stands for: a concept's line every edge from
 * `from` to `to` and every symmetric edge back, a domain's line every `depends_on` edge its ends' domains
 * roll up. O(edges between its ends), then O(1) once the line is seen.
 */
export function lineRelations(lineKey: string, edges: readonly WorldEdge[], captions: ReadonlyMap<string, string>, domainOf: DomainOf | null): readonly LineRelation[] {
  const index = indexOf(edges, captions, domainOf);
  const known = index.byLine.get(lineKey);
  if (known !== undefined) return known;
  const colon = lineKey.indexOf(":");
  const arrow = lineKey.indexOf(">", colon + 1);
  const from = lineKey.slice(colon + 1, arrow);
  const to = lineKey.slice(arrow + 1);
  const relations: LineRelation[] = [];
  const add = (edge: WorldEdge, forward: boolean) => relations.push({ edge, label: captions.get(edge.id!)!, directional: isDirectionalRelation(edge.relationType), forward });
  if (isDomain(domainOf, from) && isDomain(domainOf, to)) {
    for (const edge of index.byDomains.get(`${from}>${to}`) ?? NO_EDGES) add(edge, true);
  } else {
    for (const edge of index.byPair.get(`${from}>${to}`) ?? NO_EDGES) add(edge, true);
    for (const edge of index.byPair.get(`${to}>${from}`) ?? NO_EDGES) if (!isDirectionalRelation(edge.relationType)) add(edge, false);
  }
  index.byLine.set(lineKey, relations);
  return relations;
}

/** The frame an edge was last captioned in, the caption's place in that frame's list and its line's reach. */
interface Claim { stamp: number; index: number; reach: number }
/** One claim per edge ever captioned, reused, so a frame's dedupe allocates nothing. */
const claims = new Map<string, Claim>();
let stamp = 0;

/**
 * One caption per captioned relation touching `focusId` on the drawn focus lines, for its line's middle
 * or, where that is taken, a clear place along the line, its arrow the way its own edge runs. An edge two
 * lines stand for, as while a selection moves, is captioned once, on the line drawn furthest.
 * O(lines + their relations).
 */
export function focusLineCaptions(lines: readonly DrawnFocusLine[], focusId: string, relationsOf: (lineKey: string) => readonly LineRelation[]): RelationCaption[] {
  stamp += 1;
  const out: RelationCaption[] = [];
  for (const line of lines) {
    if (line.reach < CAPTION_REACH) continue;
    const relations = relationsOf(line.key);
    for (const relation of relations) {
      const { edge } = relation;
      if (edge.sourceId !== focusId && edge.targetId !== focusId) continue;
      let claim = claims.get(edge.id!);
      if (claim === undefined) claims.set(edge.id!, (claim = { stamp: 0, index: -1, reach: 0 }));
      if (claim.stamp === stamp && line.reach <= claim.reach) continue;
      const { a, c, b } = line.path;
      const source = relation.forward ? a : b;
      const target = relation.forward ? b : a;
      const caption: RelationCaption = {
        edgeId: edge.id!, text: relationCaptionText(relation.label, source, target, relation.directional),
        x: (a.x + 2 * c.x + b.x) / 4, y: (a.y + 2 * c.y + b.y) / 4, priority: FOCUS_PRIORITY, normal: captionNormal(source, target),
        // From source to target whichever way the line was drawn, so a seat means one place on both.
        line: { a: source, c, b: target }, slides: line.reach >= SLIDE_REACH,
      };
      if (claim.stamp === stamp) out[claim.index] = caption;
      else {
        claim.stamp = stamp;
        claim.index = out.length;
        out.push(caption);
      }
      claim.reach = line.reach;
    }
  }
  return out;
}

const reservations: CaptionReservation[] = [];
const reservationPool: CaptionReservation[] = [];

function reserve(minX: number, minY: number, maxX: number, maxY: number): void {
  const count = reservations.length;
  const box = reservationPool[count] ?? (reservationPool[count] = { minX: 0, minY: 0, maxX: 0, maxY: 0 });
  box.minX = minX;
  box.minY = minY;
  box.maxX = maxX;
  box.maxY = maxY;
  reservations.push(box);
}

/** The boxes a caption keeps off: every disc, dot, name and exit tag the Flat frame drew, and the project's hub. O(marks). */
function drawnReservations(marks: DialFrameMarks): readonly CaptionReservation[] {
  reservations.length = 0;
  for (const d of marks.discs) reserve(d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r);
  for (const g of marks.glyphs) reserve(g.x - g.r, g.y - g.r, g.x + g.r, g.y + g.r);
  for (const t of marks.texts) reserve(t.box.minX, t.box.minY, t.box.maxX, t.box.maxY);
  for (const d of lastProjectDiscs()) reserve(d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r);
  eachDrawnExitTag(reserve);
  return reservations;
}

/** What each world's captions drew the frame before. */
const memories = new WeakMap<TopologyWorld, CaptionMemory>();

/**
 * While the dock names relations, the Flat frame captions its own focus lines, off its marks, names and
 * tags and inside the free map. Each holds its seat from frame to frame, and the map keeps drawing while
 * one fades.
 */
export function paintFocusLineCaptions(frame: FrameInputs, result: DialFrameResult, model: Pick<DialModel, "domainOf">): void {
  let memory = memories.get(frame.world);
  if (!memory) memories.set(frame.world, (memory = new CaptionMemory()));
  memory.beginFrame();
  const captions = frame.relationCaptions;
  const focusId = frame.focusedNodeId;
  if (!captions || captions.size === 0 || focusId === null) return;
  const edges = frame.world.edges;
  const candidates = focusLineCaptions(lastFocusLines(), focusId, (key) => lineRelations(key, edges, captions, model.domainOf));
  if (candidates.length === 0) return;
  for (const caption of candidates) caption.held = memory.seatOf(caption.edgeId);
  const insets = frame.panelInsets ?? { left: 0, right: 0 };
  const safe = { left: insets.left, right: frame.viewportWidth - insets.right, top: frame.tokens.safeInsetTop, bottom: frame.viewportHeight - frame.tokens.safeInsetBottom };
  const ctx = frame.ctx;
  const placed = placeRelationCaptions(candidates, drawnReservations(result.marks as DialFrameMarks), safe, (text) => measureLabelWidth(ctx, "capability", text, 1), CAPTION_HEIGHT_PX, { fades: !frame.reducedMotion });
  const drawn = memory.step(placed, frame.now, frame.reducedMotion);
  if (drawn.moving) result.branchMembersAnimating = true;
  passState.drawnRelationCaptions = drawn.captions;
  drawRelationCaptions(ctx, passState.drawnRelationCaptions, frame.tokens);
}
