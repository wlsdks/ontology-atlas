import type { MapSummaryKind, MapSummaryPicture } from '@/shared/lib/vault-folder/map-summary/map-summary';
import type { OrganizationType } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { lightTour } from '@/shared/ui/marks/folder-map-stage/stage-picture';

/**
 * The door stage's pictures in pixels, pure: what is drawn, where, and when it arrives. Time is in
 * steps of `--motion-fast`; the renderer turns `at` into an animation delay. Every picture is laid
 * out to fill the box it is given, from the 1040 px window's stage to a 2560 px one.
 */

/** The map's four kind silhouettes, the organization map's three families, and an unknown concept. */
export type SceneShape = MapSummaryKind | OrganizationType | 'dot';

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
}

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
}

/** A file handing its concept to the map: a dashed line from the row to the concept. */
export interface SceneLead {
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
}

/** A concept in a tree to lay out: its children stand on the next ring, inside its sector. */
export interface SceneTree {
  id: string;
  shape: SceneShape;
  label?: string | null;
  ghost?: boolean;
  children?: SceneTree[];
}

/** Half extents at scale 1, the map's silhouettes at the door's size (`STAGE_NODE_HALF`), and the organization map's families. */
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

function half(shape: SceneShape, scale: number, hub: boolean) {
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
export function fillFrame(x: number, y: number, width: number, height: number, room: number): Frame {
  const ry = Math.max(40, height / 2 - room);
  const rx = Math.min(Math.max(40, width / 2 - room), ry * MAX_ELLIPSE_RATIO);
  return { cx: x + width / 2, cy: y + height / 2, rx, ry: Math.min(ry, rx * MAX_ELLIPSE_RATIO) };
}

/** Distance from a mark's centre to its outline along `angle`, corners ignored. */
export function outlineDistance(node: Pick<SceneNode, 'shape' | 'halfWidth' | 'halfHeight'>, angle: number): number {
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  switch (node.shape) {
    case 'capability':
    case 'system':
    case 'work':
    case 'dot':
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

function weight(tree: SceneTree): number {
  return tree.children?.length ? tree.children.reduce((sum, child) => sum + weight(child), 0) : 1;
}

interface Placed {
  tree: SceneTree;
  x: number;
  y: number;
  depth: number;
  parent: string | null;
}

/**
 * A radial tree: the root at the centre, each ring at its share of the frame, each child in a
 * sector as wide as its leaves. O(n).
 */
export function layoutRadialTree(root: SceneTree, frame: Frame, rings: readonly number[], startAngle = -Math.PI / 2): Placed[] {
  const placed: Placed[] = [{ tree: root, x: frame.cx, y: frame.cy, depth: 0, parent: null }];
  const visit = (tree: SceneTree, from: number, span: number, depth: number) => {
    const children = tree.children ?? [];
    const total = children.reduce((sum, child) => sum + weight(child), 0);
    let cursor = from;
    for (const child of children) {
      const share = (span * weight(child)) / total;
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
export function layoutByTable(root: SceneTree, frame: Frame, table: Readonly<Record<string, readonly [number, number]>>): Placed[] {
  const placed: Placed[] = [];
  const visit = (tree: SceneTree, parent: string | null, depth: number) => {
    const [fx, fy] = table[tree.id] ?? [0, 0];
    placed.push({ tree, x: frame.cx + fx * frame.rx, y: frame.cy + fy * frame.ry, depth, parent });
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

function treeEdges(placed: readonly Placed[], nodes: ReadonlyMap<string, SceneNode>): SceneEdge[] {
  return placed
    .filter((place) => place.parent !== null)
    .map((place) => {
      const child = nodes.get(place.tree.id)!;
      const parent = nodes.get(place.parent!)!;
      return {
        from: parent.id,
        to: child.id,
        at: Math.max(parent.at, child.at),
        tier: child.ghost ? 'ghost' : parent.hub ? 'main' : 'tree',
      } satisfies SceneEdge;
    });
}

/** Characters of a typed folder name the panel's root row holds before it ends in an ellipsis. */
const ROOT_ROW_CHARACTERS = 22;

/** The panel's root row: the typed name, cut to the panel's width. */
export function rootRowText(folderName: string): string {
  const cut = folderName.length > ROOT_ROW_CHARACTERS ? `${folderName.slice(0, ROOT_ROW_CHARACTERS - 1)}…` : folderName;
  return `${cut}/`;
}

/** The panel a preview reads from: the left share of the box, rows centred on its height. */
function panelFor(width: number, height: number, rowCount: number, scale: number): ScenePanel {
  const rowHeight = Math.round(Math.min(30, 22 * Math.min(scale, 1.3)));
  const panelWidth = Math.round(Math.min(340, Math.max(196, width * 0.3)));
  const panelHeight = rowHeight * rowCount + 28;
  return { x: 0, y: Math.max(0, (height - panelHeight) / 2), width: panelWidth, height: panelHeight, rowHeight };
}

interface RowSpec {
  id: string;
  text: string;
  depth: number;
  icon: 'folder' | 'file';
  at: number;
  litAt?: number;
  written?: boolean;
}

function placeRows(panel: ScenePanel, specs: readonly RowSpec[]): SceneRow[] {
  return specs.map((spec, index) => ({
    id: spec.id,
    text: spec.text,
    depth: spec.depth,
    icon: spec.icon,
    x: panel.x + 14 + spec.depth * 14,
    y: panel.y + 14 + panel.rowHeight * (index + 0.5),
    at: spec.at,
    litAt: spec.litAt ?? null,
    written: spec.written === true,
  }));
}

/** Where a concept lifting out of a row starts: the row's right end. */
function rowAnchor(panel: ScenePanel, row: SceneRow): { x: number; y: number } {
  return { x: panel.x + panel.width - 12, y: row.y };
}

/* ------------------------------------------------------------------------------------------ */

export interface ExampleNames {
  project: string;
  domains: readonly string[];
}

/** Capabilities per example domain, and elements per capability: a shop of 5 domains, 12 capabilities, 19 elements. */
const EXAMPLE_SHAPE: readonly (readonly number[])[] = [[2, 1, 2], [1, 2], [2, 1, 1], [2, 1], [1, 2]];

/**
 * How files become a map, built in front of the person: the project, then its domains one after
 * another, their capabilities, and the elements last, each rising out of its parent along the
 * relation that draws with it.
 */
export function exampleScene(names: ExampleNames, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const root: SceneTree = {
    id: 'hub',
    shape: 'project',
    label: names.project,
    children: EXAMPLE_SHAPE.map((capabilities, d) => ({
      id: `d${d}`,
      shape: 'domain',
      label: names.domains[d] ?? null,
      children: capabilities.map((elements, c) => ({
        id: `d${d}c${c}`,
        shape: 'capability',
        children: Array.from({ length: elements }, (_, e) => ({ id: `d${d}c${c}e${e}`, shape: 'element' }) as SceneTree),
      })),
    })),
  };
  const frame = fillFrame(0, 0, width, height, EDGE_ROOM_PX * scale);
  const placed = layoutRadialTree(root, frame, [0.4, 0.72, 0.98], -Math.PI / 2 + 0.35);
  const byDepth = [0, 0, 0, 0];
  const counts = [1, 0, 0, 0];
  for (const place of placed) if (place.depth > 0) counts[place.depth] += 1;
  /* Each ring starts once the ring inside it has begun to land, and staggers over its own span. */
  const ringStart = [0, 2, 7, 12];
  const ringSpan = [0, 4, 5, 6];
  const nodes = new Map<string, SceneNode>();
  for (const place of placed) {
    const order = byDepth[place.depth]++;
    const at = ringStart[place.depth] + (counts[place.depth] > 1 ? (ringSpan[place.depth] * order) / (counts[place.depth] - 1) : 0);
    const parent = place.parent ? nodes.get(place.parent)! : null;
    nodes.set(place.tree.id, node(place, scale, at, parent));
  }
  return {
    width,
    height,
    scale,
    nodes: [...nodes.values()],
    edges: treeEdges(placed, nodes),
    rows: [],
    leads: [],
    panel: null,
    tour: ['d1', 'hub', 'd2', 'd2c0', 'd2c0e0'],
    end: 20,
  };
}

/**
 * A recent folder's own last map, filling the box: its summary's places stretched to the frame,
 * ring by ring out of the hub, names where they keep clear of each other.
 */
export function summaryScene(picture: MapSummaryPicture, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const count = picture.nodes.length;
  const hub = picture.nodes[0]?.kind === 'project' ? 0 : null;
  const children: number[][] = Array.from({ length: count }, () => []);
  const parentOf = new Array<number>(count).fill(-1);
  for (const [parent, child] of picture.edges.slice(0, picture.treeEdgeCount)) {
    children[parent].push(child);
    if (parentOf[child] === -1) parentOf[child] = parent;
  }
  const depth = new Array<number>(count).fill(-1);
  const queue: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (parentOf[index] !== -1) continue;
    depth[index] = index === hub ? 0 : 1;
    queue.push(index);
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const child of children[queue[cursor]]) {
      if (depth[child] !== -1) continue;
      depth[child] = depth[queue[cursor]] + 1;
      queue.push(child);
    }
  }
  for (let index = 0; index < count; index += 1) if (depth[index] === -1) depth[index] = 1;

  const reach = picture.nodes.reduce((max, mark) => Math.max(max, Math.hypot(mark.x, mark.y)), 0) || 1;
  const frame = fillFrame(0, 0, width, height, EDGE_ROOM_PX * scale);
  const ringCount = new Map<number, number>();
  for (const value of depth) ringCount.set(value, (ringCount.get(value) ?? 0) + 1);
  const ringSeen = new Map<number, number>();
  const nodes: SceneNode[] = picture.nodes.map((mark, index) => {
    const ring = depth[index];
    const order = ringSeen.get(ring) ?? 0;
    ringSeen.set(ring, order + 1);
    const inRing = ringCount.get(ring) ?? 1;
    const at = ring === 0 ? 0 : 1 + (ring - 1) * 4 + (inRing > 1 ? (4 * order) / (inRing - 1) : 0);
    const x = frame.cx + (mark.x / reach) * frame.rx;
    const y = frame.cy + (mark.y / reach) * frame.ry;
    return {
      id: String(index),
      shape: mark.kind,
      x,
      y,
      ...half(mark.kind, scale, index === hub),
      label: picture.labels.get(index) ?? null,
      at,
      fromX: 0,
      fromY: 0,
      travel: false,
      hub: index === hub,
      ghost: false,
    };
  });
  for (const mark of nodes) {
    const parent = parentOf[Number(mark.id)];
    const origin = parent !== -1 ? nodes[parent] : hub !== null ? nodes[hub] : null;
    if (origin && origin !== mark) {
      mark.fromX = origin.x - mark.x;
      mark.fromY = origin.y - mark.y;
    }
  }
  keepClearLabels(nodes);
  const edges: SceneEdge[] = picture.edges.map(([from, to], position) => ({
    from: String(from),
    to: String(to),
    at: Math.max(nodes[from].at, nodes[to].at),
    tier: position >= picture.treeEdgeCount ? 'relation' : from === hub ? 'main' : 'tree',
  }));
  const firstRing = depth.flatMap((ring, index) => (ring === 1 ? [index] : []));
  const tour = lightTour(hub, children, firstRing).map(String);
  const deepest = Math.max(...depth);
  return { width, height, scale, nodes, edges, rows: [], leads: [], panel: null, tour, end: 1 + Math.max(0, deepest - 1) * 4 + 6 };
}

/** Estimated ink of a name, Latin then CJK, so names that would overlap are dropped in ring order. */
function labelWidth(label: string): number {
  let width = 0;
  for (const character of label) width += (character.codePointAt(0) ?? 0) >= 0x2e80 ? 12 : 6.8;
  return width;
}

function keepClearLabels(nodes: SceneNode[]): void {
  const kept: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const mark of [...nodes].sort((a, b) => a.at - b.at)) {
    if (!mark.label) continue;
    const width = labelWidth(mark.label) + 8;
    const top = mark.y + mark.halfHeight + 2;
    const box = { left: mark.x - width / 2, right: mark.x + width / 2, top, bottom: top + 18 };
    if (kept.some((other) => box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom)) mark.label = null;
    else kept.push(box);
  }
}

/**
 * A folder read before the door kept pictures: as many unknown concepts as it last counted,
 * gathered round a hub, with no relations drawn because none are known.
 */
export function placeholderScene(conceptCount: number | null, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const count = Math.max(12, Math.min(160, conceptCount ?? 24));
  const frame = fillFrame(0, 0, width, height, EDGE_ROOM_PX * scale);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const hub: SceneNode = {
    id: 'hub', shape: 'project', x: frame.cx, y: frame.cy, ...half('project', scale, true), label: null,
    at: 0, fromX: 0, fromY: 0, travel: false, hub: true, ghost: false,
  };
  const nodes: SceneNode[] = [hub];
  const spread = Math.min(10, count * 0.08);
  for (let index = 1; index < count; index += 1) {
    const radius = 0.18 + 0.8 * Math.sqrt(index / count);
    const angle = index * golden;
    const x = frame.cx + Math.cos(angle) * frame.rx * radius;
    const y = frame.cy + Math.sin(angle) * frame.ry * radius;
    nodes.push({
      id: `p${index}`, shape: 'dot', x, y, ...half('dot', scale, false), label: null,
      at: 1 + (spread * index) / count, fromX: (frame.cx - x) * 0.4, fromY: (frame.cy - y) * 0.4, travel: false, hub: false, ghost: false,
    });
  }
  return { width, height, scale, nodes, edges: [], rows: [], leads: [], panel: null, tour: [], end: 2 + spread };
}

/* ------------------------------------------------------------------------------------------ */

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
  const panel = panelFor(width, height, specs.length, scale);
  const rows = placeRows(panel, specs);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const mapLeft = panel.width + 24;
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
  const placed = layoutRadialTree(root, frame, [0.36, 0.68, 0.98], Math.PI * 0.75);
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
      nodes.set(place.tree.id, node(place, scale, at, rowAnchor(panel, row), true));
      leads.push({ row: row.id, node: place.tree.id, at: at - 0.2 });
    } else {
      nodes.set(place.tree.id, node(place, scale, at, null));
    }
  }
  /* Built from the leaves up, so a relation draws when its parent arrives, from the parent's end. */
  const edges = treeEdges(placed, nodes);
  const end = Math.max(arrival.get('hub') ?? 0, rowById.get('atlas')!.at) + 3;
  return { width, height, scale, nodes: [...nodes.values()], edges, rows, leads, panel, tour: ['domain-checkout', 'hub', 'domain-refunds', 'capability-refund', 'element-refund.ts'], end };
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
  operations: [-0.4, 0.2],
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

/** The seven type folders in the order an organization folder lists them (`organization/_template.md`). */
const TYPE_FOLDERS: readonly { type: OrganizationType; folder: string }[] = [
  { type: 'unit', folder: 'units' },
  { type: 'role', folder: 'roles' },
  { type: 'system', folder: 'systems' },
  { type: 'work', folder: 'work' },
  { type: 'decision', folder: 'decisions' },
  { type: 'commitment', folder: 'commitments' },
  { type: 'goal', folder: 'goals' },
];

/**
 * FDE: the folder unfolds, `sources/` first, then `organization/` and its seven type folders one
 * after another, each handing its documents to the organization's map: who in rounded squares,
 * what is done and with what in discs, what was decided, promised or wanted in diamonds.
 */
export function organizationScene(folderName: string, names: OrganizationNames, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const specs: RowSpec[] = [
    { id: 'root', text: rootRowText(folderName), depth: 0, icon: 'folder', at: 0 },
    { id: 'sources', text: 'sources/', depth: 1, icon: 'folder', at: 0.6 },
    { id: 'source-a', text: 'kickoff.md', depth: 2, icon: 'file', at: 1.2, litAt: 3 },
    { id: 'source-b', text: 'ops-email.md', depth: 2, icon: 'file', at: 1.8, litAt: 4 },
    { id: 'organization', text: 'organization/', depth: 1, icon: 'folder', at: 2.4, written: true },
    { id: 'template', text: '_template.md', depth: 2, icon: 'file', at: 3, written: true },
  ];
  const folderAt = new Map<OrganizationType, number>();
  TYPE_FOLDERS.forEach(({ type, folder }, index) => {
    const at = 6 + index * 2;
    folderAt.set(type, at);
    specs.push({ id: `folder-${type}`, text: `${folder}/`, depth: 2, icon: 'folder', at, litAt: at + 0.4, written: true });
  });
  const panel = panelFor(width, height, specs.length, scale);
  const rows = placeRows(panel, specs);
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
  const mapLeft = panel.width + 24;
  const frame = fillFrame(mapLeft, 0, width - mapLeft, height, EDGE_ROOM_PX * scale * 1.2);
  const placed = layoutByTable(root, frame, ORGANIZATION_PLACES);
  const nodes = new Map<string, SceneNode>();
  const leads: SceneLead[] = [];
  const perType = new Map<OrganizationType, number>();
  for (const place of placed) {
    const type = place.tree.shape as OrganizationType;
    const order = perType.get(type) ?? 0;
    perType.set(type, order + 1);
    const at = (folderAt.get(type) ?? 0) + 0.8 + order * 0.6;
    const row = rowById.get(`folder-${type}`)!;
    nodes.set(place.tree.id, node(place, scale, at, rowAnchor(panel, row), true));
    leads.push({ row: row.id, node: place.tree.id, at: at - 0.2 });
  }
  const relations: SceneEdge[] = ORGANIZATION_RELATIONS.map(([from, to]) => ({ from, to, at: Math.max(nodes.get(from)!.at, nodes.get(to)!.at), tier: 'relation' }));
  const edges = [...treeEdges(placed, nodes).map((edge) => ({ ...edge, tier: edge.from === 'customer' ? 'main' : 'tree' }) satisfies SceneEdge), ...relations];
  const end = Math.max(...[...nodes.values()].map((mark) => mark.at)) + 4;
  return { width, height, scale, nodes: [...nodes.values()], edges, rows, leads, panel, tour: ['ship', 'customer', 'operations', 'clerk', 'intake'], end };
}

/** What an empty folder's starter writes, in the language its files are written in (`templates/starter-vault`). */
export const EMPTY_STARTER_TITLES = {
  project: 'My project',
  domain: 'Example domain',
  capability: 'Example capability',
  element: 'Example element',
} as const;

/** The starter's chain to the right of the project, and the vacant places round it. */
const EMPTY_PLACES: Readonly<Record<string, readonly [number, number]>> = {
  project: [0, 0],
  domain: [0.42, 0.14],
  capability: [0.68, -0.3],
  element: [0.95, -0.66],
  'g-c0': [0.76, 0.52],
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

/**
 * Empty: the starter's four files land one after another and each becomes its concept, the
 * project first; then the vacant places the folder grows into open round it, dashed, for the
 * person's agent to fill.
 */
export function emptyScene(folderName: string, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const specs: RowSpec[] = [
    { id: 'root', text: rootRowText(folderName), depth: 0, icon: 'folder', at: 0 },
    { id: 'readme', text: 'README.md', depth: 1, icon: 'file', at: 0.6, written: true },
    { id: 'project', text: 'project.md', depth: 1, icon: 'file', at: 1.2, litAt: 2, written: true },
    { id: 'domains', text: 'domains/', depth: 1, icon: 'folder', at: 1.8, written: true },
    { id: 'domain', text: 'example-domain.md', depth: 2, icon: 'file', at: 2.4, litAt: 5, written: true },
    { id: 'capabilities', text: 'capabilities/', depth: 1, icon: 'folder', at: 3, written: true },
    { id: 'capability', text: 'example-capability.md', depth: 2, icon: 'file', at: 3.6, litAt: 8, written: true },
    { id: 'elements', text: 'elements/', depth: 1, icon: 'folder', at: 4.2, written: true },
    { id: 'element', text: 'example-element.md', depth: 2, icon: 'file', at: 4.8, litAt: 11, written: true },
    { id: 'agents', text: 'AGENTS.md', depth: 1, icon: 'file', at: 5.4, written: true },
    { id: 'sources', text: 'sources/', depth: 1, icon: 'folder', at: 6, written: true },
  ];
  const panel = panelFor(width, height, specs.length, scale);
  const rows = placeRows(panel, specs);
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const ghost = (id: string, shape: SceneShape, children: SceneTree[] = []): SceneTree => ({ id, shape, ghost: true, children });
  const root: SceneTree = {
    id: 'project',
    shape: 'project',
    label: EMPTY_STARTER_TITLES.project,
    children: [
      {
        id: 'domain',
        shape: 'domain',
        label: EMPTY_STARTER_TITLES.domain,
        children: [
          { id: 'capability', shape: 'capability', label: EMPTY_STARTER_TITLES.capability, children: [{ id: 'element', shape: 'element', label: EMPTY_STARTER_TITLES.element }] },
          ghost('g-c0', 'capability', [ghost('g-c0e0', 'element')]),
        ],
      },
      ghost('g-d1', 'domain', [ghost('g-d1c0', 'capability', [ghost('g-d1c0e0', 'element')]), ghost('g-d1c1', 'capability')]),
      ghost('g-d2', 'domain', [ghost('g-d2c0', 'capability', [ghost('g-d2c0e0', 'element'), ghost('g-d2c0e1', 'element')])]),
      ghost('g-d3', 'domain', [ghost('g-d3c0', 'capability'), ghost('g-d3c1', 'capability')]),
    ],
  };
  const mapLeft = panel.width + 24;
  const frame = fillFrame(mapLeft, 0, width - mapLeft, height, EDGE_ROOM_PX * scale * 1.2);
  const placed = layoutByTable(root, frame, EMPTY_PLACES);
  const nodes = new Map<string, SceneNode>();
  const leads: SceneLead[] = [];
  let ghostOrder = 0;
  for (const place of placed) {
    const row = rowById.get(place.tree.id);
    if (row && row.litAt !== null) {
      const at = row.litAt + 0.6;
      nodes.set(place.tree.id, node(place, scale, at, rowAnchor(panel, row), true));
      leads.push({ row: row.id, node: place.tree.id, at: at - 0.2 });
    } else {
      const parent = place.parent ? nodes.get(place.parent) ?? null : null;
      nodes.set(place.tree.id, node(place, scale, 15 + ghostOrder++ * 0.45, parent));
    }
  }
  const end = 15 + ghostOrder * 0.45 + 4;
  return { width, height, scale, nodes: [...nodes.values()], edges: treeEdges(placed, nodes), rows, leads, panel, tour: ['project', 'domain', 'capability', 'element'], end };
}
