import type { MapSummaryKind, MapSummaryPicture } from '@/shared/lib/vault-folder/map-summary';
import type { OrganizationType } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { islandScene, ISLAND_NAME_HEIGHT_PX, type IslandBox } from './island-layout';

/**
 * The door stage's pictures in pixels, pure: what is drawn, where, and when it arrives. Time is in
 * steps of `--motion-fast`; the renderer turns `at` into an animation delay. Every picture is laid
 * out to fill the box it is given, from the 1040 px window's stage to a 2560 px one.
 */

/**
 * The map's four kind silhouettes, the organization map's three families, an unknown concept, and
 * the filled speck an island draws a member as when its marks would be too small to read. An
 * organization folder adds a taught job, the end of the line to the jobs not named (no mark), and
 * its documents gathered on one disc.
 */
export type SceneShape = MapSummaryKind | OrganizationType | 'dot' | 'speck' | 'job' | 'more' | 'documents';

export interface SceneNode {
  id: string;
  shape: SceneShape;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  label: string | null;
  /** The step it arrives on. */
  at: number;
  /** Where it arrives from, relative to its place: its parent, or the file it lifts out of. */
  fromX: number;
  fromY: number;
  /** Lifted out of a file in the panel: it travels further, so it takes longer. */
  travel: boolean;
  hub: boolean;
  /** A vacant place the folder grows into, drawn dashed. */
  ghost: boolean;
  /** Where its name stands: under the mark unless a relation leaves that way. */
  labelSide?: LabelSide;
  /** The step its name fades in on; unset, two steps after the mark. */
  labelAt?: number;
  /** The width a name is held to when it may be too long for the box: the renderer ends it with an ellipsis there. */
  labelRoom?: number;
  /** A number set after the name. */
  count?: number;
  /** A second line under the name, from the same left edge. */
  note?: string;
  /** The radius of a quiet ground under the mark. */
  ground?: number;
  /** What stands on a disc, as one SVG path of circles centred on it: rings, or filled dots where rings would touch. */
  dots?: { path: string; filled: boolean };
}

export type LabelSide = 'below' | 'above' | 'right' | 'left';

export type SceneEdgeTier = 'main' | 'tree' | 'relation' | 'ghost';

export interface SceneEdge {
  from: string;
  to: string;
  at: number;
  tier: SceneEdgeTier;
}

/** A line of the panel beside the map: a folder or a file of the source it is built from. */
export interface SceneRow {
  id: string;
  text: string;
  depth: number;
  icon: 'folder' | 'file';
  x: number;
  y: number;
  at: number;
  /** The step it lights up on, when it is read. */
  litAt: number | null;
  /** Written by Atlas, not read by it. */
  written: boolean;
  /** Not there yet: added later by the person or their agent. */
  later: boolean;
  /** What the row is for, at the panel's right end; null when the panel has no room for notes. */
  note: string | null;
}

/** A row a preview's panel lists, before the picture times and places it. */
export interface PanelRowInput {
  id: string;
  text: string;
  depth: number;
  icon: 'folder' | 'file';
  written: boolean;
  note: string | null;
  /** The concept this row hands to the map: a starter concept's kind or an organization type. */
  holds: SceneShape | null;
}

/** A file handing its concept to the map: a dashed line from the row's end to the concept's outline. */
export interface SceneLead extends SceneSegment {
  row: string;
  node: string;
  at: number;
}

export interface ScenePanel {
  x: number;
  y: number;
  width: number;
  height: number;
  rowHeight: number;
}

export interface ScenePicture {
  width: number;
  height: number;
  /** Mark size over the door's 1040 px base. */
  scale: number;
  nodes: SceneNode[];
  edges: SceneEdge[];
  rows: SceneRow[];
  leads: SceneLead[];
  panel: ScenePanel | null;
  /** The ids the light walks, along drawn relations. */
  tour: string[];
  /** The step the picture is whole on; the ambient loop starts there. */
  end: number;
  /**
   * Set on a first-run example: its light walks `tour` from this step as a plain path, one
   * relation per `--motion-slow`, with no ring at a stop and no swell of the hub after. Unset, the
   * reading light walks from `end`.
   */
  pathAt?: number;
  /**
   * `each`: every mark and relation arrives on its own step, rising out of its parent. `ring`: a
   * large picture arrives a few steps at a time, every mark sharing its step faded in together,
   * so a swap starts a handful of animations instead of hundreds. `islands`: a folder's own map,
   * each domain travelling out of the hub with its disc, its members blooming out of it.
   */
  arrival: SceneArrival;
  /** A folder's own map: its islands, bridges and names (`islandScene`). */
  islands: SceneIslands | null;
}

export type SceneArrival = 'each' | 'ring' | 'islands';

/** One domain's disc and what stands on it, which travel out of the hub together. */
export interface SceneIsland {
  id: string;
  x: number;
  y: number;
  radius: number;
  /** The hub, relative to the disc's centre: where it travels from and contracts back to. */
  fromX: number;
  fromY: number;
  /** A vacant place, drawn as a dashed circle. */
  ghost: boolean;
  /** The domain's node id; null for the hub's own disc. */
  domain: string | null;
  /** Node ids standing on the disc, in spiral order. */
  members: string[];
  /**
   * Above `EACH_ARRIVAL_MAX_MARKS` members in a picture, they bloom as a few spiral bands, one
   * animation each, instead of one each; null when every member blooms on its own.
   */
  bands: { at: number; members: string[] }[] | null;
  /** The concepts not drawn, as one SVG path of specks. */
  specks: string;
  /** Relations whose ends both stand on this disc. */
  relations: { from: string; to: string }[];
}

/** A line joining two islands, as an SVG path; its width says how many relations it carries. */
export interface SceneBridge {
  id: string;
  path: string;
  width: number;
  straight: boolean;
}

export interface SceneIslandName {
  id: string;
  /** The name as set, perhaps shortened with an ellipsis, and the whole name for a tooltip. */
  text: string;
  label: string;
  total: number;
  box: IslandBox;
  anchor: 'start' | 'middle' | 'end';
}

export interface SceneIslands {
  islands: SceneIsland[];
  bridges: SceneBridge[];
  names: SceneIslandName[];
  /** The step bridges, spokes, relations, specks and names fade in on, after the members bloom. */
  lateAt: number;
  /** A line set under the hub, and a warning dot at the hub's corner, for a folder not reached. */
  note: { x: number; y: number; text: string } | null;
  alert: { x: number; y: number } | null;
}

/** A concept in a tree to lay out: its children stand on the next ring, inside its sector. */
export interface SceneTree {
  id: string;
  shape: SceneShape;
  label?: string | null;
  ghost?: boolean;
  children?: SceneTree[];
}

/** Half extents at scale 1, the map's silhouettes at the door's size, and the organization map's families. */
const HALF: Record<SceneShape, { halfWidth: number; halfHeight: number }> = {
  project: { halfWidth: 15, halfHeight: 15 },
  domain: { halfWidth: 15, halfHeight: 9 },
  capability: { halfWidth: 5.5, halfHeight: 5.5 },
  element: { halfWidth: 4.5, halfHeight: 4.5 },
  unit: { halfWidth: 12, halfHeight: 12 },
  role: { halfWidth: 10, halfHeight: 10 },
  system: { halfWidth: 10, halfHeight: 10 },
  work: { halfWidth: 10, halfHeight: 10 },
  decision: { halfWidth: 11, halfHeight: 11 },
  commitment: { halfWidth: 11, halfHeight: 11 },
  goal: { halfWidth: 11, halfHeight: 11 },
  dot: { halfWidth: 3, halfHeight: 3 },
  speck: { halfWidth: 1.6, halfHeight: 1.6 },
  job: { halfWidth: 4, halfHeight: 4 },
  more: { halfWidth: 4, halfHeight: 4 },
  documents: { halfWidth: 46, halfHeight: 46 },
};

/** The pane a 1040 x 720 window gives the stage; marks grow with the box from there. */
const BASE_SIDE_PX = 520;
const MAX_MARK_SCALE = 1.75;
/** Room kept at the box's edge for a mark and the name under it. */
const EDGE_ROOM_PX = 34;
/** A wide box is filled as an ellipse, but no flatter than this. */
const MAX_ELLIPSE_RATIO = 1.45;
const EDGE_GAP_PX = 3;
const HUB_SCALE = 1.25;

export function markScale(width: number, height: number): number {
  return Math.min(MAX_MARK_SCALE, Math.max(1, Math.min(width, height) / BASE_SIDE_PX));
}

export function half(shape: SceneShape, scale: number, hub: boolean) {
  const base = HALF[shape];
  const grow = scale * (hub ? HUB_SCALE : 1);
  return { halfWidth: base.halfWidth * grow, halfHeight: base.halfHeight * grow };
}

interface Frame {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** The ellipse a picture fills inside a box, room kept at its edges. */
function fillFrame(x: number, y: number, width: number, height: number, room: number): Frame {
  const ry = Math.max(40, height / 2 - room);
  const rx = Math.min(Math.max(40, width / 2 - room), ry * MAX_ELLIPSE_RATIO);
  return { cx: x + width / 2, cy: y + height / 2, rx, ry: Math.min(ry, rx * MAX_ELLIPSE_RATIO) };
}

/** Distance from a mark's centre to its outline along `angle`, corners ignored. */
function outlineDistance(node: Pick<SceneNode, 'shape' | 'halfWidth' | 'halfHeight'>, angle: number): number {
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  switch (node.shape) {
    case 'capability':
    case 'system':
    case 'work':
    case 'dot':
    case 'speck':
    case 'job':
    case 'more':
    case 'documents':
      return node.halfWidth;
    case 'decision':
    case 'commitment':
    case 'goal':
      return 1 / (cos / node.halfWidth + sin / node.halfHeight);
    case 'project': {
      const apothem = node.halfWidth * Math.cos(Math.PI / 6);
      const sector = Math.PI / 3;
      const offset = ((angle % sector) + sector) % sector;
      return apothem / Math.cos(Math.min(offset, sector - offset));
    }
    default:
      return Math.min(cos === 0 ? Infinity : node.halfWidth / cos, sin === 0 ? Infinity : node.halfHeight / sin);
  }
}

export interface SceneSegment {
  x: number;
  y: number;
  angleDeg: number;
  length: number;
}

/** The visible stretch between two marks, outline to outline. */
export function segmentBetween(from: SceneNode, to: SceneNode): SceneSegment {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const start = outlineDistance(from, angle) + EDGE_GAP_PX;
  const end = outlineDistance(to, angle + Math.PI) + EDGE_GAP_PX;
  return {
    x: from.x + Math.cos(angle) * start,
    y: from.y + Math.sin(angle) * start,
    angleDeg: (angle * 180) / Math.PI,
    length: Math.max(0, Math.hypot(to.x - from.x, to.y - from.y) - start - end),
  };
}

/** Leaves under each tree id, counted once in post-order. O(n). */
function leafCounts(root: SceneTree): Map<string, number> {
  const counts = new Map<string, number>();
  const count = (tree: SceneTree): number => {
    const leaves = tree.children?.length ? tree.children.reduce((sum, child) => sum + count(child), 0) : 1;
    counts.set(tree.id, leaves);
    return leaves;
  };
  count(root);
  return counts;
}

interface Placed {
  tree: SceneTree;
  x: number;
  y: number;
  depth: number;
  parent: string | null;
}

/**
 * A scene's radial tree: the root at the centre, each ring at its share of the frame, each child
 * in a sector as wide as its leaves. O(n): leaf counts are taken once before the walk.
 */
function layoutSceneTree(root: SceneTree, frame: Frame, rings: readonly number[], startAngle = -Math.PI / 2): Placed[] {
  const leaves = leafCounts(root);
  const placed: Placed[] = [{ tree: root, x: frame.cx, y: frame.cy, depth: 0, parent: null }];
  const visit = (tree: SceneTree, from: number, span: number, depth: number) => {
    const children = tree.children ?? [];
    const total = leaves.get(tree.id)!;
    let cursor = from;
    for (const child of children) {
      const share = (span * leaves.get(child.id)!) / total;
      const angle = cursor + share / 2;
      const ring = rings[Math.min(depth, rings.length - 1)];
      placed.push({
        tree: child,
        x: frame.cx + Math.cos(angle) * frame.rx * ring,
        y: frame.cy + Math.sin(angle) * frame.ry * ring,
        depth: depth + 1,
        parent: tree.id,
      });
      visit(child, cursor, share, depth + 1);
      cursor += share;
    }
  };
  visit(root, startAngle, Math.PI * 2, 0);
  return placed;
}

/** A tree drawn at set places, each a share of the frame's half axes from its centre (-1 to 1). O(n). */
function layoutByTable(root: SceneTree, frame: Frame, table: Readonly<Record<string, readonly [number, number]>>): Placed[] {
  const placed: Placed[] = [];
  const visit = (tree: SceneTree, parent: string | null, depth: number) => {
    const [shareX, shareY] = table[tree.id] ?? [0, 0];
    placed.push({ tree, x: frame.cx + shareX * frame.rx, y: frame.cy + shareY * frame.ry, depth, parent });
    for (const child of tree.children ?? []) visit(child, tree.id, depth + 1);
  };
  visit(root, null, 0);
  return placed;
}

function node(placed: Placed, scale: number, at: number, from: { x: number; y: number } | null, travel = false): SceneNode {
  const hub = placed.depth === 0;
  return {
    id: placed.tree.id,
    shape: placed.tree.shape,
    x: placed.x,
    y: placed.y,
    ...half(placed.tree.shape, scale, hub),
    label: placed.tree.label ?? null,
    at,
    fromX: from ? from.x - placed.x : 0,
    fromY: from ? from.y - placed.y : 0,
    travel,
    hub,
    ghost: placed.tree.ghost === true,
  };
}

/**
 * A concept lifted out of a file travels over `--motion-expressive` (five steps) while a relation
 * draws over `--motion-slow` (three); a relation to it starts once it has all but landed, so the
 * line never reaches a place the concept has not.
 */
const LIFTED_LANDING_STEPS = 3;

/** The step a relation between two concepts may start drawing on: once both are in place. */
export function relationAt(one: SceneNode, other: SceneNode): number {
  return Math.max(...[one, other].map((mark) => mark.at + (mark.travel ? LIFTED_LANDING_STEPS : 0)));
}

/** The light's glow radius at the door's base size; its core is 2 px. */
export const LIGHT_GLOW_PX = 8;

/** A relation draws over this many steps (`--motion-slow`); the light waits for the last. */
export const RELATION_DRAW_STEPS = 3;

function treeEdges(placed: readonly Placed[], nodes: ReadonlyMap<string, SceneNode>): SceneEdge[] {
  return placed
    .filter((place) => place.parent !== null)
    .map((place) => {
      const child = nodes.get(place.tree.id)!;
      const parent = nodes.get(place.parent!)!;
      return {
        from: parent.id,
        to: child.id,
        at: relationAt(parent, child),
        tier: child.ghost ? 'ghost' : parent.hub ? 'main' : 'tree',
      } satisfies SceneEdge;
    });
}

/** A row of a preview's panel before it is placed. */
interface RowSpec {
  id: string;
  text: string;
  depth: number;
  icon: 'folder' | 'file';
  at: number;
  litAt?: number;
  written?: boolean;
  later?: boolean;
  note?: string | null;
}

/** Panel geometry: its inset and corner, a row's indent per depth, its icon and the gap after it,
 * the room kept at its right end, and the band a read row lights, inset from the panel. */
export const PANEL_GEOMETRY = {
  insetPx: 14,
  radiusPx: 10,
  indentPx: 14,
  iconPx: 16,
  endRoomPx: 14,
  noteGapPx: 12,
  bandInsetPx: 6,
  bandGapPx: 2,
  bandRadiusPx: 5,
} as const;
const ROW_INSET_PX = PANEL_GEOMETRY.insetPx;
/** Estimated advance of the panel's mono label step (11.5 px): JetBrains Mono, then CJK and emoji. */
const ROW_NARROW_CHAR_PX = 6.9;
const ROW_WIDE_CHAR_PX = 11.5;
/** Estimated advance of a note, in the sans label step. */
const NOTE_NARROW_CHAR_PX = 6.2;
/** Notes show only while the panel that holds them stays within this much of the box. */
const PANEL_NOTE_MAX_PX = 380;
const PANEL_NOTE_MAX_SHARE = 0.38;
/** The panel never takes more than this share of the box, so the map keeps room. */
const PANEL_MAX_SHARE = 0.45;
const PANEL_PREFERRED_SHARE = 0.3;
const PANEL_PREFERRED_MAX_PX = 340;
/** The folder's own name widens the panel at most this far past its preferred width; a longer one is cut. */
const ROOT_WIDENS_SHARE = 1.25;
/** Between the panel and the map's frame. */
const PANEL_MAP_GAP_PX = 24;

function isWideCharacter(character: string): boolean {
  return (character.codePointAt(0) ?? 0) >= 0x2e80;
}

function rowTextPx(text: string): number {
  let width = 0;
  for (const character of text) width += isWideCharacter(character) ? ROW_WIDE_CHAR_PX : ROW_NARROW_CHAR_PX;
  return width;
}

function noteTextPx(note: string): number {
  let width = 0;
  for (const character of note) width += isWideCharacter(character) ? ROW_WIDE_CHAR_PX : NOTE_NARROW_CHAR_PX;
  return width;
}

/** What a row spends besides its text: inset, indent, icon, and the room at its end. */
function rowChromePx(depth: number): number {
  return ROW_INSET_PX + depth * PANEL_GEOMETRY.indentPx + PANEL_GEOMETRY.iconPx + PANEL_GEOMETRY.endRoomPx;
}

/** A row's text cut by code point to the room it has, a folder keeping its trailing slash. O(length). */
export function fitRowText(text: string, roomPx: number): string {
  if (rowTextPx(text) <= roomPx) return text;
  const folder = text.endsWith('/');
  const characters = Array.from(folder ? text.slice(0, -1) : text);
  const suffix = folder ? '…/' : '…';
  let room = roomPx - rowTextPx(suffix);
  let kept = 0;
  while (kept < characters.length && room - rowTextPx(characters[kept]) >= 0) room -= rowTextPx(characters[kept++]);
  return `${characters.slice(0, kept).join('')}${suffix}`;
}

/**
 * The panel a preview reads from, at the box's left, rows centred on its height: as wide as its
 * widest row needs, within its share of the box, and wider for the rows' notes only while that
 * stays small; a row that still does not fit is cut. The folder's own name widens it only a little,
 * so a long name cannot crowd the map. O(rows).
 */
function layoutPanel(width: number, height: number, specs: readonly RowSpec[], scale: number): { panel: ScenePanel; rows: SceneRow[] } {
  const rowHeight = Math.round(Math.min(30, 22 * Math.min(scale, 1.3)));
  const inner = specs.filter((spec) => spec.depth > 0);
  const needed = Math.max(0, ...inner.map((spec) => rowChromePx(spec.depth) + rowTextPx(spec.text)));
  const neededWithNotes = Math.max(
    0,
    ...inner.map((spec) => rowChromePx(spec.depth) + rowTextPx(spec.text) + (spec.note ? PANEL_GEOMETRY.noteGapPx + noteTextPx(spec.note) : 0)),
  );
  const preferred = Math.min(PANEL_PREFERRED_MAX_PX, width * PANEL_PREFERRED_SHARE);
  const root = specs.find((spec) => spec.depth === 0);
  const rootNeeded = root ? Math.min(preferred * ROOT_WIDENS_SHARE, rowChromePx(0) + rowTextPx(root.text)) : 0;
  const notesFit = inner.some((spec) => spec.note) && neededWithNotes <= Math.min(PANEL_NOTE_MAX_PX, width * PANEL_NOTE_MAX_SHARE);
  const panelWidth = Math.round(Math.min(width * PANEL_MAX_SHARE, Math.max(notesFit ? neededWithNotes : needed, rootNeeded, preferred)));
  const panelHeight = rowHeight * specs.length + ROW_INSET_PX * 2;
  const panel = { x: 0, y: Math.max(0, (height - panelHeight) / 2), width: panelWidth, height: panelHeight, rowHeight };
  const rows = specs.map((spec, index) => ({
    id: spec.id,
    text: fitRowText(spec.text, panelWidth - rowChromePx(spec.depth)),
    depth: spec.depth,
    icon: spec.icon,
    x: panel.x + ROW_INSET_PX + spec.depth * PANEL_GEOMETRY.indentPx,
    y: panel.y + ROW_INSET_PX + rowHeight * (index + 0.5),
    at: spec.at,
    litAt: spec.litAt ?? null,
    written: spec.written === true,
    later: spec.later === true,
    note: notesFit ? spec.note ?? null : null,
  }));
  return { panel, rows };
}

/** Where a preview's map begins, right of its panel. */
function mapLeftOf(panel: ScenePanel): number {
  return panel.x + panel.width + PANEL_MAP_GAP_PX;
}

/** A starter's map keeps a little more room at its edges than a folder's, for its longer names. */
function previewRoom(scale: number): number {
  return EDGE_ROOM_PX * scale * 1.2;
}

/** A lead starts drawing this many steps before its concept lands. */
const LEAD_HEAD_START_STEPS = 0.2;

/** The lead from a row's end to a concept's outline. */
function leadTo(panel: ScenePanel, row: SceneRow, target: SceneNode, at: number): SceneLead {
  const start = rowAnchor(panel, row);
  const angle = Math.atan2(target.y - start.y, target.x - start.x);
  const length = Math.hypot(target.x - start.x, target.y - start.y) - outlineDistance(target, angle + Math.PI) - EDGE_GAP_PX;
  return { row: row.id, node: target.id, at: at - LEAD_HEAD_START_STEPS, x: start.x, y: start.y, angleDeg: (angle * 180) / Math.PI, length: Math.max(0, length) };
}

/** Whether the segment from (x, y) along (dx, dy) for `length` passes through `box` (Liang-Barsky). O(1). */
export function segmentCrossesBox(x: number, y: number, dx: number, dy: number, length: number, box: SceneBox): boolean {
  let enter = 0;
  let leave = length;
  for (const [direction, low, high, from] of [[dx, box.left, box.right, x], [dy, box.top, box.bottom, y]] as const) {
    if (Math.abs(direction) < 1e-9) {
      if (from < low || from > high) return false;
      continue;
    }
    const first = (low - from) / direction;
    const second = (high - from) / direction;
    enter = Math.max(enter, Math.min(first, second));
    leave = Math.min(leave, Math.max(first, second));
    if (enter > leave) return false;
  }
  return true;
}

/** The air a lead keeps from any concept or name it passes, so it never reads as touching one. */
const LEAD_CLEARANCE_PX = 12;

function grown(box: SceneBox, byPx: number): SceneBox {
  return { left: box.left - byPx, right: box.right + byPx, top: box.top - byPx, bottom: box.bottom + byPx };
}

/**
 * The leads whose straight path keeps clear of every concept and name but their own concept's:
 * one that would cross another is left out, and its concept still lifts out of its row. O(l · n).
 */
function leadsClearOf(leads: readonly SceneLead[], nodes: Iterable<SceneNode>, scale: number): SceneLead[] {
  const marks = [...nodes];
  return leads.filter((lead) => {
    const radians = (lead.angleDeg * Math.PI) / 180;
    const dx = Math.cos(radians);
    const dy = Math.sin(radians);
    return marks.every((mark) => {
      if (mark.id === lead.node) return true;
      const label = labelBox(mark);
      const clear = LEAD_CLEARANCE_PX * scale;
      return !segmentCrossesBox(lead.x, lead.y, dx, dy, lead.length, grown(markBox(mark), clear)) && !(label && segmentCrossesBox(lead.x, lead.y, dx, dy, lead.length, grown(label, clear)));
    });
  });
}

/** Where a concept lifting out of a row starts: the row's right end. */
function rowAnchor(panel: ScenePanel, row: SceneRow): { x: number; y: number } {
  return { x: panel.x + panel.width - PANEL_GEOMETRY.endRoomPx, y: row.y };
}

/**
 * Above this many marks a picture arrives ring by ring (`SceneArrival`), and a folder's islands
 * bloom band by band: one running animation per mark costs frames past it.
 */
const EACH_ARRIVAL_MAX_MARKS = 80;
/** Spiral bands an island's members bloom in when they bloom together. */
const BLOOM_BANDS = 4;

/**
 * An island's arrival, in steps of `--motion-fast`: domains travel out over 0.45 of `--motion-slow`
 * (three steps), members bloom in spiral order across one `--motion-slow`, the rest fades in last.
 */
const ISLAND_TRAVEL_STEPS = 1.35;
const ISLAND_BLOOM_STEPS = 3;
const ISLAND_LATE_STEPS = ISLAND_TRAVEL_STEPS + ISLAND_BLOOM_STEPS;
const ISLAND_END_STEPS = 6;

function specksPath(points: readonly number[], radius: number): string {
  let path = '';
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index] - radius;
    const y = points[index + 1];
    path += `M${x.toFixed(1)} ${y.toFixed(1)}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0`;
  }
  return path;
}

/** A speck's radius in px, at the island's mark scale. */
const SPECK_RADIUS_PX = 1.1;

/**
 * A recent folder's own last map as domain islands filling the box (`island-layout.ts`): each
 * domain's disc travels out of the hub, its members bloom out of the domain, then the bridges,
 * spokes and names fade in. O(n + e + P·k⁴), as `islandScene`.
 */
export function summaryScene(picture: MapSummaryPicture, width: number, height: number): ScenePicture {
  const layout = islandScene(picture, width, height, HALF.project.halfWidth * HUB_SCALE);
  const { scale } = layout;
  const hubId = layout.hubNode >= 0 ? String(layout.hubNode) : null;
  const nodes: SceneNode[] = [];
  const nodeAt = (index: number, at: number, from: { x: number; y: number } | null): SceneNode => {
    const kind = picture.nodes[index].kind;
    const isHub = index === layout.hubNode;
    const shape: SceneShape = layout.dots && !isHub && kind !== 'domain' ? 'speck' : kind;
    const x = layout.x[index];
    const y = layout.y[index];
    return {
      id: String(index), shape, x, y, ...half(shape, scale, isHub), label: null, at,
      fromX: from ? from.x - x : 0, fromY: from ? from.y - y : 0, travel: false, hub: isHub, ghost: false,
    };
  };
  if (layout.hubNode >= 0) nodes.push(nodeAt(layout.hubNode, 0, null));
  const memberCount = layout.islands.reduce((sum, island) => sum + island.members.length, layout.hubDisc.members.length);
  const banded = memberCount > EACH_ARRIVAL_MAX_MARKS;
  const toScene = (island: (typeof layout.islands)[number], id: string): SceneIsland => {
    const domain = island === layout.hubDisc ? null : String(island.node);
    if (domain !== null) nodes.push(nodeAt(island.node, 0, null));
    const count = island.members.length;
    const bandCount = Math.min(BLOOM_BANDS, count);
    const bands: SceneIsland['bands'] = banded ? Array.from({ length: bandCount }, (_, band) => ({ at: ISLAND_TRAVEL_STEPS + ISLAND_BLOOM_STEPS * (bandCount > 1 ? band / (bandCount - 1) : 0), members: [] })) : null;
    island.members.forEach((member, order) => {
      if (bands) {
        const band = bands[Math.min(bandCount - 1, Math.floor((order * bandCount) / count))];
        band.members.push(String(member));
        nodes.push(nodeAt(member, band.at, null));
        return;
      }
      const bloom = count > 1 ? order / (count - 1) : 0;
      nodes.push(nodeAt(member, ISLAND_TRAVEL_STEPS + ISLAND_BLOOM_STEPS * bloom, { x: island.x, y: island.y }));
    });
    return {
      id, x: island.x, y: island.y, radius: island.radius, fromX: layout.hubX - island.x, fromY: layout.hubY - island.y, ghost: false,
      domain, members: island.members.map(String), bands, specks: specksPath(island.specks, SPECK_RADIUS_PX * scale), relations: [],
    };
  };
  const islands = layout.islands.map((island, index) => toScene(island, `island-${index}`));
  const hubDisc = layout.hubDisc.members.length > 0 || layout.hubDisc.specks.length > 0 ? toScene(layout.hubDisc, 'island-hub') : null;
  for (const [from, to] of layout.relations) {
    const island = layout.island[from];
    const owner = island >= 0 ? islands[island] : hubDisc;
    owner?.relations.push({ from: String(from), to: String(to) });
  }
  const edges: SceneEdge[] = layout.spokes && hubId !== null
    ? layout.islands.map((island) => ({ from: hubId, to: String(island.node), at: ISLAND_LATE_STEPS, tier: 'main' as const }))
    : [];
  const bridges: SceneBridge[] = layout.bridges.map((bridge) => ({
    id: `bridge-${bridge.from}-${bridge.to}`,
    width: bridge.width,
    straight: bridge.straight,
    path: bridge.straight
      ? `M${bridge.x1.toFixed(1)} ${bridge.y1.toFixed(1)}L${bridge.x2.toFixed(1)} ${bridge.y2.toFixed(1)}`
      : `M${bridge.x1.toFixed(1)} ${bridge.y1.toFixed(1)}Q${bridge.cx.toFixed(1)} ${bridge.cy.toFixed(1)} ${bridge.x2.toFixed(1)} ${bridge.y2.toFixed(1)}`,
  }));
  const names: SceneIslandName[] = layout.names.map((name) => {
    const island = layout.islands[name.island];
    return { id: `name-${name.island}`, text: name.text, label: island.label ?? '', total: island.total, box: name.box, anchor: name.anchor };
  });
  const domainIds = layout.islands.map((island) => String(island.node));
  const tour = layout.spokes && hubId !== null ? (domainIds.length > 1 ? [domainIds[0], hubId, domainIds[1]] : [hubId, domainIds[0]]) : [];
  return {
    width, height, scale, nodes, edges, rows: [], leads: [], panel: null, tour, end: ISLAND_END_STEPS, arrival: 'islands',
    islands: { islands: hubDisc ? [hubDisc, ...islands] : islands, bridges, names, lateAt: ISLAND_LATE_STEPS, note: null, alert: null },
  };
}

/** A hub standing alone, in dashed ink when the folder could not be reached. */
function loneHub(width: number, height: number, ghost: boolean): SceneNode {
  const scale = markScale(width, height);
  return {
    id: 'hub', shape: 'project', x: width / 2, y: height / 2, ...half('project', scale, true), label: null,
    at: 0, fromX: 0, fromY: 0, travel: false, hub: true, ghost,
  };
}

function ghostIsland(id: string, x: number, y: number, radius: number, hub: SceneNode): SceneIsland {
  return { id, x, y, radius, fromX: hub.x - x, fromY: hub.y - y, ghost: true, domain: null, members: [], bands: null, specks: '', relations: [] };
}

/** Where a folder's first islands will stand, at three o'clock steps of a third of a turn. */
const VACANT_ISLAND_ANGLES = [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
const VACANT_REACH_SHARE = 0.27;
const VACANT_RADIUS_SHARE = 0.12;

/** A folder with no concepts yet: its hub and three dashed places its first domains will take. */
export function vacantScene(width: number, height: number): ScenePicture {
  const hub = loneHub(width, height, false);
  const side = Math.min(width, height);
  const islands = VACANT_ISLAND_ANGLES.map((angle, index) =>
    ghostIsland(`vacant-${index}`, hub.x + Math.cos(angle) * side * VACANT_REACH_SHARE, hub.y + Math.sin(angle) * side * VACANT_REACH_SHARE, side * VACANT_RADIUS_SHARE, hub),
  );
  return {
    width, height, scale: markScale(width, height), nodes: [hub], edges: [], rows: [], leads: [], panel: null, tour: [], end: ISLAND_END_STEPS, arrival: 'islands',
    islands: { islands, bridges: [], names: [], lateAt: ISLAND_LATE_STEPS, note: null, alert: null },
  };
}

const UNREACHED_RADIUS_SHARE = 0.32;
const NOTE_GAP_PX = 14;

/** A folder Atlas could not reach: a dashed hub in one dashed disc, and the line saying so under it. */
export function unreachedScene(note: string, width: number, height: number): ScenePicture {
  const hub = loneHub(width, height, true);
  const corner = hub.halfWidth * Math.cos(Math.PI / 6);
  return {
    width, height, scale: markScale(width, height), nodes: [hub], edges: [], rows: [], leads: [], panel: null, tour: [], end: ISLAND_END_STEPS, arrival: 'islands',
    islands: {
      islands: [ghostIsland('unreached', hub.x, hub.y, Math.min(width, height) * UNREACHED_RADIUS_SHARE, hub)],
      bridges: [], names: [], lateAt: ISLAND_LATE_STEPS,
      note: { x: hub.x, y: hub.y + hub.halfHeight + NOTE_GAP_PX + ISLAND_NAME_HEIGHT_PX / 2, text: note },
      alert: { x: hub.x + corner, y: hub.y + hub.halfHeight * 0.55 },
    },
  };
}

export interface SceneBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A name's box starts this far below its mark's outline, and pads its text this much each side. */
export const LABEL_GAP_PX = 3;
export const LABEL_PAD_PX = 4;
/** A hub's name beside it stands further off: its relations leave its corners, close beside the name. A job's does too. */
const HUB_SIDE_GAP_PX = 8;
/**
 * The hub's name, a domain's or unit's, and every other: each on its own step of the text ramp. An
 * organization folder adds a job's name, a line that stands in a job's place, and its disc's name.
 */
export type LabelStep = 'hub' | 'major' | 'minor' | 'job' | 'place' | 'disc';
/** Each step's size and line height in px (`text-body-lg`, `text-body`, `text-label`, `text-title`; a disc's as an island's name). */
export const LABEL_TYPE: Record<LabelStep, { fontPx: number; linePx: number }> = {
  hub: { fontPx: 14.5, linePx: 22 },
  major: { fontPx: 13, linePx: 20 },
  minor: { fontPx: 11.5, linePx: 16 },
  job: { fontPx: 16, linePx: 24 },
  place: { fontPx: 13, linePx: 20 },
  disc: { fontPx: 13, linePx: 18 },
};
/** Between a disc's name and its number (`ml-1.5`). */
const COUNT_GAP_PX = 6;
/** Estimated advance of Pretendard over its size: Latin and digits, then CJK and emoji. */
const LABEL_NARROW_EM = 0.6;
const LABEL_WIDE_EM = 1;

export function labelStep(node: Pick<SceneNode, 'hub' | 'shape' | 'ghost'>): LabelStep {
  if (node.hub) return 'hub';
  switch (node.shape) {
    case 'job':
      return node.ghost ? 'place' : 'job';
    case 'more':
      return 'place';
    case 'documents':
      return 'disc';
    case 'domain':
    case 'unit':
      return 'major';
    default:
      return 'minor';
  }
}

function nameTextPx(text: string, fontPx: number): number {
  let width = 0;
  for (const character of text) width += (isWideCharacter(character) ? LABEL_WIDE_EM : LABEL_NARROW_EM) * fontPx;
  return width;
}

/** The width a name is set in at its step, padding included. */
export function labelWidth(node: Pick<SceneNode, 'hub' | 'shape' | 'ghost' | 'label' | 'count' | 'labelRoom'>): number {
  const countPx = node.count === undefined ? 0 : COUNT_GAP_PX + nameTextPx(String(node.count), LABEL_TYPE.minor.fontPx);
  const namePx = nameTextPx(node.label ?? '', LABEL_TYPE[labelStep(node)].fontPx);
  return Math.min(node.labelRoom ?? Infinity, namePx) + countPx + LABEL_PAD_PX * 2;
}

/** The box a mark's name covers, as the renderer sets it: centred under or over the mark, or beside it. */
export function labelBox(node: SceneNode): SceneBox | null {
  if (!node.label) return null;
  const { linePx } = LABEL_TYPE[labelStep(node)];
  const width = labelWidth(node);
  if (node.labelSide === 'right' || node.labelSide === 'left') {
    const gap = node.hub || node.shape === 'job' || node.shape === 'more' ? HUB_SIDE_GAP_PX : LABEL_GAP_PX;
    const left = node.labelSide === 'right' ? node.x + node.halfWidth + gap : node.x - node.halfWidth - gap - width;
    return { left, right: left + width, top: node.y - linePx / 2, bottom: node.y + linePx / 2 };
  }
  const top = node.labelSide === 'above' ? node.y - node.halfHeight - LABEL_GAP_PX - linePx : node.y + node.halfHeight + LABEL_GAP_PX;
  return { left: node.x - width / 2, right: node.x + width / 2, top, bottom: top + linePx };
}

/** A name fades in this many steps after its mark sets out, unless a mark is still passing it. */
const NAME_DELAY_STEPS = 2;
/** Steps a mark takes to land: rising out of its parent (`--motion-slow`), or travelling (`--motion-expressive`). */
export const RISE_STEPS = 3;
export const TRAVEL_STEPS = 5;
/** How far past its place `--motion-ease-place` carries a mark, as a share of its way. */
const OVERSHOOT_SHARE = 0.1;

/** The box a mark sweeps on its way in: from its source at 0.4 of its size to its place, and a little past it. */
function sweptBox(node: SceneNode): SceneBox {
  const reach = Math.hypot(node.fromX, node.fromY) * OVERSHOOT_SHARE;
  const start = { x: node.x + node.fromX, y: node.y + node.fromY, halfWidth: node.halfWidth * 0.4, halfHeight: node.halfHeight * 0.4 };
  return {
    left: Math.min(start.x - start.halfWidth, node.x - node.halfWidth - reach),
    right: Math.max(start.x + start.halfWidth, node.x + node.halfWidth + reach),
    top: Math.min(start.y - start.halfHeight, node.y - node.halfHeight - reach),
    bottom: Math.max(start.y + start.halfHeight, node.y + node.halfHeight + reach),
  };
}

/**
 * The marks with each name's step set: two after its mark sets out, or once every mark whose way in
 * crosses the name has landed, its own included, so nothing moves under a name already showing. O(n²).
 */
export function withNameSteps(nodes: readonly SceneNode[]): SceneNode[] {
  const swept = nodes.map((node) => ({ box: sweptBox(node), landed: node.at + (node.travel ? TRAVEL_STEPS : RISE_STEPS) }));
  return nodes.map((node) => {
    const name = labelBox(node);
    if (!name) return node;
    let at = node.at + NAME_DELAY_STEPS;
    for (const way of swept) if (boxesOverlap(way.box, name)) at = Math.max(at, way.landed);
    return { ...node, labelAt: at };
  });
}

/**
 * The marks whose names a relation runs under: only these are set on the stage's surface, so a
 * name no line reaches shows no plate against the hub's halo. O(n · e).
 */
export function namesOverRelations(picture: Pick<ScenePicture, 'nodes' | 'edges'>): Set<string> {
  const byId = new Map(picture.nodes.map((node) => [node.id, node]));
  const segments = picture.edges.flatMap((edge) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    return from && to ? [segmentBetween(from, to)] : [];
  });
  const covered = new Set<string>();
  for (const node of picture.nodes) {
    const box = labelBox(node);
    if (!box) continue;
    const crossed = segments.some((segment) => {
      const radians = (segment.angleDeg * Math.PI) / 180;
      return segmentCrossesBox(segment.x, segment.y, Math.cos(radians), Math.sin(radians), segment.length, box);
    });
    if (crossed) covered.add(node.id);
  }
  return covered;
}

export function markBox(node: SceneNode): SceneBox {
  return { left: node.x - node.halfWidth, right: node.x + node.halfWidth, top: node.y - node.halfHeight, bottom: node.y + node.halfHeight };
}

export function boxesOverlap(one: SceneBox, other: SceneBox): boolean {
  return one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
}

/** Dots drawn round the hub at most, and when the count is unknown. */
const PLACEHOLDER_MAX_DOTS = 159;
const PLACEHOLDER_UNKNOWN_DOTS = 24;

/** FNV-1a over a folder's path: one folder always turns its spiral the same way, two folders differently. O(length). */
function pathSeed(path: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < path.length; index += 1) hash = Math.imul(hash ^ path.charCodeAt(index), 0x01000193) >>> 0;
  return hash;
}

/**
 * A folder read before the door kept pictures: as many unknown concepts as it last counted,
 * gathered round a hub, with no relations drawn because none are known. `folderPath` seeds where
 * the spiral starts and which way it winds, so two unread folders never draw the same picture;
 * without one it starts at zero and winds clockwise.
 */
export function placeholderScene(conceptCount: number | null, width: number, height: number, folderPath: string | null = null): ScenePicture {
  const scale = markScale(width, height);
  const dots = Math.min(PLACEHOLDER_MAX_DOTS, Math.max(0, conceptCount ?? PLACEHOLDER_UNKNOWN_DOTS));
  const count = dots + 1;
  const frame = fillFrame(0, 0, width, height, EDGE_ROOM_PX * scale);
  const seed = folderPath ? pathSeed(folderPath) : 0;
  const start = ((seed % 3600) / 3600) * 2 * Math.PI;
  const winding = seed & 0x8000 ? -1 : 1;
  const golden = winding * Math.PI * (3 - Math.sqrt(5));
  const hub: SceneNode = {
    id: 'hub', shape: 'project', x: frame.cx, y: frame.cy, ...half('project', scale, true), label: null,
    at: 0, fromX: 0, fromY: 0, travel: false, hub: true, ghost: false,
  };
  const nodes: SceneNode[] = [hub];
  const spread = Math.min(10, count * 0.08);
  const eachArrives = count <= EACH_ARRIVAL_MAX_MARKS;
  for (let index = 1; index < count; index += 1) {
    const radius = 0.18 + 0.8 * Math.sqrt(index / count);
    const angle = start + index * golden;
    const x = frame.cx + Math.cos(angle) * frame.rx * radius;
    const y = frame.cy + Math.sin(angle) * frame.ry * radius;
    nodes.push({
      id: `p${index}`, shape: 'dot', x, y, ...half('dot', scale, false), label: null,
      at: 1 + (eachArrives ? (spread * index) / count : Math.round((spread * index) / count)),
      fromX: eachArrives ? (frame.cx - x) * 0.4 : 0,
      fromY: eachArrives ? (frame.cy - y) * 0.4 : 0,
      travel: false, hub: false, ghost: false,
    });
  }
  return { width, height, scale, nodes, edges: [], rows: [], leads: [], panel: null, tour: [], end: 2 + spread, arrival: eachArrives ? 'each' : 'ring', islands: null };
}

/** The names an organization folder shows at most; past them the last row says how many more there are. */
const JOB_ROWS_MAX = 12;
/** The centre mark's ground over its half width, as wide as the disc a small map's hub stands on. */
const GROUND_SHARE = 2.1;
const DOCUMENT_DOTS_MAX = 200;
const DOCUMENT_RING_PX = 3;
/** Under this much disc radius per root of the count, rings would touch: filled dots stand instead. */
const DOCUMENT_RING_ROOM_PX = 5;
const DOCUMENT_DISC_LEAST_PX = 40;
const JOB_LINE_LEAST_PX = 80;

export interface OrganizationFolderInput {
  /** The taught jobs' names in the order shown; null for a folder counted before they were kept. */
  jobNames: readonly string[] | null;
  /** Null when never counted: nothing is said of the jobs then. */
  jobCount: number | null;
  documentCount: number;
  words: {
    noJob: string;
    noJobNext: string;
    /** Stands for the names not read yet. */
    jobs: string;
    /** The last row past the names. */
    moreJobs: string;
    documents: string;
  };
}

type JobRow = Pick<SceneNode, 'shape' | 'ghost'> & { label: string; note?: string };

/** The names an organization folder's picture shows, in the order given. */
export function shownJobs(names: readonly string[], count: number): readonly string[] {
  return names.slice(0, count > JOB_ROWS_MAX ? JOB_ROWS_MAX - 1 : JOB_ROWS_MAX);
}

function jobRows({ jobNames, jobCount, documentCount, words }: OrganizationFolderInput): JobRow[] {
  if (jobCount === null) return [];
  if (jobCount === 0) return documentCount > 0 ? [] : [{ shape: 'job', ghost: true, label: words.noJob, note: words.noJobNext }];
  if (jobNames === null) return [{ shape: 'job', ghost: false, label: words.jobs }];
  const shown = shownJobs(jobNames, jobCount);
  const rows: JobRow[] = shown.map((label) => ({ shape: 'job', ghost: false, label }));
  return jobCount > shown.length ? [...rows, { shape: 'more', ghost: false, label: words.moreJobs }] : rows;
}

/** The words the picture shows, whole, for its label: the drawing itself is hidden from a screen reader. */
export function organizationFolderWords(input: OrganizationFolderInput): string[] {
  /* The label's own count already says how many jobs wait for their names. */
  if (input.jobNames === null && input.jobCount !== 0) return [];
  return jobRows(input).flatMap((row) => (row.note ? [row.label, row.note] : [row.label]));
}

/** The documents' disc: one dot a document in a golden-angle spiral. */
function documentDots(count: number, radius: number): SceneNode['dots'] {
  const drawn = Math.min(DOCUMENT_DOTS_MAX, count);
  const room = radius / Math.sqrt(drawn);
  const filled = room <= DOCUMENT_RING_ROOM_PX;
  const spread = radius - Math.min(13, radius * 0.16);
  const points: number[] = [];
  for (let index = 0; index < drawn; index += 1) {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const distance = spread * Math.sqrt((index + 0.5) / drawn);
    points.push(Math.cos(angle) * distance, Math.sin(angle) * distance);
  }
  return { path: specksPath(points, filled ? Number(Math.max(1.1, 0.38 * room).toFixed(2)) : DOCUMENT_RING_PX), filled };
}

/**
 * An organization folder: its mark with a line to a plain dot and name for each taught job, and its
 * documents as one counted disc at the left. The group is centred across the box. Where it is too
 * wide the disc gives way first, then the lines, and a name is cut last, because it is the answer.
 * O(names + documents), at most 12 and 200 drawn.
 */
export function organizationFolderScene(input: OrganizationFolderInput, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const { documentCount, words } = input;
  const rows = jobRows(input);
  const mark = half('project', scale, true);
  const dot = half('job', scale, false);
  const hasDisc = documentCount > 0;
  const caption = hasDisc ? labelWidth({ hub: false, shape: 'documents', ghost: false, label: words.documents, count: documentCount }) / 2 : 0;

  const textWidth = (row: JobRow) => Math.max(labelWidth({ hub: false, ...row }), row.note ? labelWidth({ hub: false, ...row, label: row.note }) : 0);
  const widest = Math.max(0, ...rows.map(textWidth));
  const rowEnds = rows.length > 0 ? dot.halfWidth * 2 + HUB_SIDE_GAP_PX : 0;
  /* What the disc's radius and the lines share; the gap to the disc is half a line. */
  const spare = width - mark.halfWidth * 2 - rowEnds - widest;
  const lineShare = hasDisc ? 1.5 : 1;
  const wantedLine = Math.min(300, Math.max(120, width * 0.22)) * (hasDisc ? 0.8 : 1);
  const wantedRadius = hasDisc ? Math.min(110, Math.max(HALF.documents.halfWidth, 20 * Math.sqrt(Math.min(DOCUMENT_DOTS_MAX, documentCount)))) * Math.min(1.2, scale) : 0;
  /* The disc's name can be wider than the disc, and then takes its left half's place. */
  const discRoom = spare - wantedLine * lineShare;
  const radius = hasDisc ? Math.max(DOCUMENT_DISC_LEAST_PX, Math.min(wantedRadius, discRoom / 2, discRoom - caption)) : 0;
  const discWidth = hasDisc ? radius + Math.max(radius, caption) : 0;
  const line = Math.max(JOB_LINE_LEAST_PX, Math.min(wantedLine, (spare - discWidth) / lineShare));
  const left = hasDisc ? discWidth + line / 2 : 0;
  const textRoom = width - left - mark.halfWidth * 2 - line - rowEnds;
  const right = rows.length > 0 ? line + rowEnds + Math.min(widest, textRoom) : 0;

  const x = (width - left - mark.halfWidth * 2 - right) / 2 + left + mark.halfWidth;
  const y = height / 2;
  const hub: SceneNode = {
    id: 'hub', shape: 'project', x, y, ...mark, label: null, at: 0, fromX: 0, fromY: 0, travel: false, hub: true, ghost: false,
    ground: mark.halfWidth * GROUND_SHARE,
  };
  const nodes: SceneNode[] = [hub];
  const edges: SceneEdge[] = [];
  if (hasDisc) {
    const discX = x - mark.halfWidth - line / 2 - radius;
    nodes.push({
      id: 'documents', shape: 'documents', x: discX, y, halfWidth: radius, halfHeight: radius, label: words.documents, count: documentCount,
      at: 1, fromX: x - discX, fromY: 0, travel: false, hub: false, ghost: false, dots: documentDots(documentCount, radius),
    });
    edges.push({ from: 'hub', to: 'documents', at: 1, tier: 'tree' });
  }
  const step = Math.min(rows.length <= 4 ? 76 : rows.length <= 7 ? 60 : 48, (height - 20) / Math.max(1, rows.length));
  const rowX = x + mark.halfWidth + line;
  rows.forEach((row, index) => {
    const rowY = y + (index - (rows.length - 1) / 2) * step;
    const at = 1 + index * Math.min(0.5, 3 / rows.length);
    /* The widest name is given exactly its width, which the sums miss by a rounding error. */
    const labelRoom = textWidth(row) > textRoom + 0.01 ? textRoom - LABEL_PAD_PX * 2 : undefined;
    nodes.push({
      id: `job-${index}`, shape: row.shape, x: rowX, y: rowY, ...dot, label: row.label, note: row.note, labelRoom, labelSide: 'right', at, fromX: x - rowX, fromY: y - rowY, travel: false, hub: false, ghost: row.ghost,
    });
    edges.push({ from: 'hub', to: `job-${index}`, at, tier: row.ghost ? 'ghost' : 'tree' });
  });
  return { width, height, scale, nodes, edges, rows: [], leads: [], panel: null, tour: [], end: ISLAND_END_STEPS, arrival: 'each', islands: null };
}

/** The code project a Code preview reads: its files, and the concept each becomes. */
const CODE_FILES = [
  { dir: 'checkout', file: 'cart.ts', capability: 'cart' },
  { dir: 'checkout', file: 'payment.ts', capability: 'payment' },
  { dir: 'refunds', file: 'refund.ts', capability: 'refund' },
  { dir: 'refunds', file: 'policy.ts', capability: 'refund' },
  { dir: 'accounts', file: 'login.ts', capability: 'sign-in' },
  { dir: 'accounts', file: 'session.ts', capability: 'sign-in' },
] as const;

/**
 * Code: a project's files light up one after another, a concept lifts out of each into the map,
 * capabilities and domains gather them and the project joins them last; then the `atlas` folder
 * the concepts are written into appears in the tree.
 */
export function codeScene(width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const dirs = [...new Set(CODE_FILES.map((entry) => entry.dir))];
  const specs: RowSpec[] = [{ id: 'root', text: 'shop/', depth: 0, icon: 'folder', at: 0 }, { id: 'src', text: 'src/', depth: 1, icon: 'folder', at: 0.5 }];
  const lit = new Map<string, number>();
  let step = 1;
  let read = 5;
  for (const dir of dirs) {
    specs.push({ id: `dir-${dir}`, text: `${dir}/`, depth: 2, icon: 'folder', at: (step += 0.5) });
    for (const entry of CODE_FILES.filter((candidate) => candidate.dir === dir)) {
      lit.set(entry.file, read);
      specs.push({ id: `file-${entry.file}`, text: entry.file, depth: 3, icon: 'file', at: (step += 0.5), litAt: read });
      read += 1.6;
    }
  }
  const readEnd = read;
  specs.push({ id: 'readme', text: 'README.md', depth: 1, icon: 'file', at: (step += 0.5) });
  specs.push({ id: 'atlas', text: 'atlas/', depth: 1, icon: 'folder', at: readEnd + 9, written: true });
  const { panel, rows } = layoutPanel(width, height, specs, scale);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const mapLeft = mapLeftOf(panel);
  const frame = fillFrame(mapLeft, 0, width - mapLeft, height, EDGE_ROOM_PX * scale);
  const root: SceneTree = {
    id: 'hub',
    shape: 'project',
    label: 'shop',
    children: dirs.map((dir) => ({
      id: `domain-${dir}`,
      shape: 'domain',
      label: dir,
      children: [...new Set(CODE_FILES.filter((entry) => entry.dir === dir).map((entry) => entry.capability))].map((capability) => ({
        id: `capability-${capability}`,
        shape: 'capability',
        label: capability,
        children: CODE_FILES.filter((entry) => entry.capability === capability).map((entry) => ({ id: `element-${entry.file}`, shape: 'element', label: entry.file }) as SceneTree),
      })),
    })),
  };
  const placed = layoutSceneTree(root, frame, [0.42, 0.78, 0.98], (Math.PI * 7) / 6);
  const nodes = new Map<string, SceneNode>();
  const leads: SceneLead[] = [];
  /* Elements first, out of their files; each parent once its last child has landed. */
  const arrival = new Map<string, number>();
  const settle = (tree: SceneTree): number => {
    if (tree.shape === 'element') {
      const file = tree.id.slice('element-'.length);
      const at = (lit.get(file) ?? 0) + 0.6;
      arrival.set(tree.id, at);
      return at;
    }
    const last = Math.max(...(tree.children ?? []).map(settle));
    const at = last + (tree.shape === 'capability' ? 3 : tree.shape === 'domain' ? 2 : 1.5);
    arrival.set(tree.id, at);
    return at;
  };
  settle(root);
  for (const place of placed) {
    const at = arrival.get(place.tree.id) ?? 0;
    if (place.tree.shape === 'element') {
      const row = rowById.get(`file-${place.tree.id.slice('element-'.length)}`)!;
      const lifted = node(place, scale, at, rowAnchor(panel, row), true);
      nodes.set(place.tree.id, lifted);
      leads.push(leadTo(panel, row, lifted, at));
    } else {
      nodes.set(place.tree.id, node(place, scale, at, null));
    }
  }
  /* Built from the leaves up, so a relation draws when its parent arrives, from the parent's end. */
  const edges = treeEdges(placed, nodes);
  const end = Math.max(Math.max(arrival.get('hub') ?? 0, rowById.get('atlas')!.at) + 3, ...edges.map((edge) => edge.at + RELATION_DRAW_STEPS));
  return { width, height, scale, nodes: withNameSteps([...nodes.values()]), edges, rows, leads: leadsClearOf(leads, nodes.values(), scale), panel, tour: [], end, arrival: 'each', islands: null };
}

export interface OrganizationNames {
  customer: string;
  operations: string;
  operationsHead: string;
  orderClerk: string;
  orderLedger: string;
  orderIntake: string;
  lateOrders: string;
  weeklyCounts: string;
  shipFast: string;
}

/** Where each organization document stands, so who sits round the customer and what they do and decide fans out. */
const ORGANIZATION_PLACES: Readonly<Record<string, readonly [number, number]>> = {
  customer: [0, -0.05],
  operations: [-0.5, 0.26],
  ship: [0.55, -0.55],
  head: [0.02, 0.66],
  clerk: [-0.82, -0.22],
  late: [0.55, 0.5],
  weekly: [0.42, 0.98],
  intake: [-0.5, -0.72],
  ledger: [0.02, -0.96],
};
/** Relations beside the tree: a promise made to the customer, a goal the team works to. */
const ORGANIZATION_RELATIONS: readonly (readonly [string, string])[] = [
  ['weekly', 'customer'],
  ['ship', 'operations'],
];

/** Steps between the panel's rows as they appear, and between two type folders handing over. */
const ROW_STEP = 0.6;
/** The first type folder follows the rows above it after this many steps, so the unfolding never stalls. */
const TYPE_FOLDER_LEAD_STEPS = 1.2;
const TYPE_FOLDER_STEP = 2;
/** A source a person adds is read this many steps after it appears. */
const SOURCE_READ_STEPS = 1.8;

/** A preview row as a panel row: `later` for what is not written, every row timed by its caller. */
function previewRowSpec(row: PanelRowInput, at: number, litAt?: number): RowSpec {
  return { id: row.id, text: row.text, depth: row.depth, icon: row.icon, at, litAt, written: row.written && row.depth > 0, later: !row.written, note: row.note };
}

/**
 * FDE: the folder unfolds, `sources/` first, then `organization/` and its seven type folders one
 * after another, each handing its documents to the organization's map: who in rounded squares,
 * what is done and with what in discs, what was decided, promised or wanted in diamonds. The
 * rows are the creation step's preview (`folderPreviewRows`); a type folder is the row that holds its type.
 */
export function organizationScene(previewRows: readonly PanelRowInput[], names: OrganizationNames, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const folderAt = new Map<SceneShape, number>();
  const rowIdOfType = new Map<SceneShape, string>();
  let order = 0;
  const typeFolderFirstStep = previewRows.filter((row) => !row.holds).length * ROW_STEP + TYPE_FOLDER_LEAD_STEPS;
  const specs = previewRows.map((row) => {
    if (row.holds) {
      const at = typeFolderFirstStep + folderAt.size * TYPE_FOLDER_STEP;
      folderAt.set(row.holds, at);
      rowIdOfType.set(row.holds, row.id);
      return previewRowSpec(row, at, at + 0.4);
    }
    const at = order++ * ROW_STEP;
    return previewRowSpec(row, at, !row.written && row.icon === 'file' ? at + SOURCE_READ_STEPS : undefined);
  });
  const { panel, rows } = layoutPanel(width, height, specs, scale);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const root: SceneTree = {
    id: 'customer',
    shape: 'unit',
    label: names.customer,
    children: [
      {
        id: 'operations',
        shape: 'unit',
        label: names.operations,
        children: [
          { id: 'head', shape: 'role', label: names.operationsHead, children: [{ id: 'late', shape: 'decision', label: names.lateOrders }, { id: 'weekly', shape: 'commitment', label: names.weeklyCounts }] },
          { id: 'clerk', shape: 'role', label: names.orderClerk, children: [{ id: 'intake', shape: 'work', label: names.orderIntake, children: [{ id: 'ledger', shape: 'system', label: names.orderLedger }] }] },
        ],
      },
      { id: 'ship', shape: 'goal', label: names.shipFast },
    ],
  };
  const mapLeft = mapLeftOf(panel);
  const frame = fillFrame(mapLeft, 0, width - mapLeft, height, previewRoom(scale));
  const placed = layoutByTable(root, frame, ORGANIZATION_PLACES);
  const nodes = new Map<string, SceneNode>();
  const leads: SceneLead[] = [];
  const perType = new Map<OrganizationType, number>();
  for (const place of placed) {
    const type = place.tree.shape as OrganizationType;
    const typeOrder = perType.get(type) ?? 0;
    perType.set(type, typeOrder + 1);
    const at = (folderAt.get(type) ?? 0) + 0.8 + typeOrder * 0.6;
    const row = rowById.get(rowIdOfType.get(type)!)!;
    const lifted = node(place, scale, at, rowAnchor(panel, row), true);
    nodes.set(place.tree.id, lifted);
    leads.push(leadTo(panel, row, lifted, at));
  }
  const relations: SceneEdge[] = ORGANIZATION_RELATIONS.map(([from, to]) => ({ from, to, at: relationAt(nodes.get(from)!, nodes.get(to)!), tier: 'relation' }));
  const edges = [...treeEdges(placed, nodes).map((edge) => ({ ...edge, tier: edge.from === 'customer' ? 'main' : 'tree' }) satisfies SceneEdge), ...relations];
  const end = Math.max(Math.max(...[...nodes.values()].map((mark) => mark.at)) + 4, ...edges.map((edge) => edge.at + RELATION_DRAW_STEPS));
  return { width, height, scale, nodes: withNameSteps([...nodes.values()]), edges, rows, leads: leadsClearOf(leads, nodes.values(), scale), panel, tour: [], end, arrival: 'each', islands: null };
}

/** The starter's concepts by the names the map gives them once the folder is made (`templates/starter-vault`). */
export type StarterNames = Readonly<Record<'project' | 'domain' | 'capability' | 'element', string>>;

/** The starter's chain stepping down from the project, and the vacant places round it. */
const EMPTY_PLACES: Readonly<Record<string, readonly [number, number]>> = {
  project: [0, -0.1],
  domain: [0.5, 0.3],
  capability: [0.05, 0.62],
  element: [0.55, 0.92],
  'g-c0': [0.95, 0.6],
  'g-c0e0': [0.98, 0.86],
  'g-d1': [-0.46, -0.36],
  'g-d1c0': [-0.88, -0.16],
  'g-d1c0e0': [-0.98, -0.62],
  'g-d1c1': [-0.56, -0.86],
  'g-d2': [-0.42, 0.46],
  'g-d2c0': [-0.66, 0.88],
  'g-d2c0e0': [-0.98, 0.66],
  'g-d2c0e1': [-0.24, 0.98],
  'g-d3': [0.1, -0.5],
  'g-d3c0': [0.4, -0.92],
  'g-d3c1': [-0.06, -0.97],
};

/** The step each starter concept's file is read on, so they hand over one after another. */
const EMPTY_CONCEPT_READ: Readonly<Partial<Record<SceneShape, number>>> = { project: 2, domain: 5, capability: 8, element: 11 };
const EMPTY_VACANT_FIRST_STEP = 15;

/**
 * Empty: the starter's files land one after another and each concept file becomes its concept,
 * the project first; then the vacant places the folder grows into open round it, dashed, for the
 * person's agent to fill. A folder that holds no starter concept (a wiki only) leaves every place
 * vacant. The rows are the creation step's preview (`folderPreviewRows`).
 */
export function emptyScene(previewRows: readonly PanelRowInput[], names: StarterNames, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const conceptRowId = new Map<SceneShape, string>();
  const specs = previewRows.map((row, index) => {
    const at = index * ROW_STEP;
    const read = row.holds ? EMPTY_CONCEPT_READ[row.holds] : undefined;
    if (row.holds && read !== undefined) conceptRowId.set(row.holds, row.id);
    return previewRowSpec(row, at, read === undefined ? undefined : Math.max(read, at + 0.8));
  });
  const { panel, rows } = layoutPanel(width, height, specs, scale);
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const ghost = (id: string, shape: SceneShape, children: SceneTree[] = []): SceneTree => ({ id, shape, ghost: true, children });
  const root: SceneTree = {
    id: 'project',
    shape: 'project',
    label: names.project,
    children: [
      {
        id: 'domain',
        shape: 'domain',
        label: names.domain,
        children: [
          { id: 'capability', shape: 'capability', label: names.capability, children: [{ id: 'element', shape: 'element', label: names.element }] },
          ghost('g-c0', 'capability', [ghost('g-c0e0', 'element')]),
        ],
      },
      ghost('g-d1', 'domain', [ghost('g-d1c0', 'capability', [ghost('g-d1c0e0', 'element')]), ghost('g-d1c1', 'capability')]),
      ghost('g-d2', 'domain', [ghost('g-d2c0', 'capability', [ghost('g-d2c0e0', 'element'), ghost('g-d2c0e1', 'element')])]),
      ghost('g-d3', 'domain', [ghost('g-d3c0', 'capability'), ghost('g-d3c1', 'capability')]),
    ],
  };
  const mapLeft = mapLeftOf(panel);
  const frame = fillFrame(mapLeft, 0, width - mapLeft, height, previewRoom(scale));
  const placed = layoutByTable(root, frame, EMPTY_PLACES);
  const nodes = new Map<string, SceneNode>();
  const leads: SceneLead[] = [];
  let ghostOrder = 0;
  for (const place of placed) {
    const row = rowById.get(conceptRowId.get(place.tree.shape) ?? '');
    if (!place.tree.ghost && row && row.litAt !== null) {
      const at = row.litAt + 0.6;
      const lifted = node(place, scale, at, rowAnchor(panel, row), true);
      nodes.set(place.tree.id, lifted);
      leads.push(leadTo(panel, row, lifted, at));
    } else {
      const parent = place.parent ? nodes.get(place.parent) ?? null : null;
      const vacant = node(place, scale, EMPTY_VACANT_FIRST_STEP + ghostOrder++ * 0.45, parent);
      nodes.set(place.tree.id, { ...vacant, ghost: true, label: null });
    }
  }
  const edges = treeEdges(placed, nodes);
  const end = Math.max(Math.max(EMPTY_VACANT_FIRST_STEP + ghostOrder * 0.45, ...specs.map((spec) => spec.at)) + 4, ...edges.map((edge) => edge.at + RELATION_DRAW_STEPS));
  return { width, height, scale, nodes: withNameSteps([...nodes.values()]), edges, rows, leads: leadsClearOf(leads, nodes.values(), scale), panel, tour: [], end, arrival: 'each', islands: null };
}
