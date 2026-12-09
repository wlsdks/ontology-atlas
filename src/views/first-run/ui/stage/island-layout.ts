import type { MapSummaryKind, MapSummaryPicture } from '@/shared/lib/vault-folder/map-summary/map-summary';

/**
 * A folder's last map as domain islands, pure and in pixels. Every first-ring domain owns a disc
 * whose area follows how many concepts it holds; its members fill the disc in a sunflower spiral,
 * capabilities inside and elements outside, and the concepts the summary did not keep are stippled
 * where they would stand. Discs pack round the hub, biggest first, near the hub and near the
 * domains they relate to, and the whole is scaled to the box. Concepts under no domain stand on
 * the hub's own disc. O(n + e + k³) for n concepts, e relations and k ≤ `ISLAND_MAX` islands.
 */

/** Islands drawn at most; smaller domains beyond it fold into the hub's disc. */
export const ISLAND_MAX = 24;

/** Radii are in pitch units, one unit the spacing of two neighbouring members. */
export const ISLAND_CORE_UNITS = 1.25;
/** The hub's disc keeps room for the hub mark, which is larger than a domain's. */
const HUB_CORE_UNITS = 1.6;
/** The hub with no members of its own. */
const HUB_ALONE_UNITS = 1.5;
const GAP_UNITS = 1.5;
const ANGLE_CANDIDATES = 48;
const MAX_ASPECT = 1.6;
const BLOCKED_PENALTY = 3;
const AFFINITY_WEIGHT = 0.5;
/** Pull of the islands' area-weighted centre back onto the hub, which holds the stage's centre. */
const BALANCE_WEIGHT = 0.6;
/** A placed disc closer than this share of its radius to the line from a candidate to the hub blocks it. */
const BLOCKING_SHARE = 0.85;

const NAME_ROOM_MAX_PX = 150;
/** Names need less room on a narrow stage; below this share of the width they fall back inside. */
const NAME_ROOM_SHARE = 0.16;
const BARE_ROOM_PX = 30;
const ROOM_Y_PX = 40;
const MAX_PITCH_PX = 46;
/** Pitch at which marks are drawn at the door's base size, and the clamp of that scale. */
const MARK_PITCH_PX = 22;
const MIN_MARK_SCALE = 0.7;
const MAX_MARK_SCALE = 1.75;
/** The largest member mark's half extent at scale 1 (a capability), plus a little air. */
const MEMBER_HALF_PX = 5.5;
const DOT_HALF_PX = 1.6;
const GROUND_AIR_PX = 2;

const SPOKE_GAP_UNITS = 2.4;
const STRAIGHT_BRIDGE_PITCHES = 2.6;
const BRIDGE_ENTRY_PX = 10;
const BRIDGE_CLEAR_PX = 3;
const MAX_BRIDGE_WIDTH = 4;

/** Undrawn concepts stippled at most; past it every m-th place is drawn. */
const SPECK_MAX = 1600;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** A name's type, as `door-scene.ts` sets it: `text-body` for the name, `text-label` for its total. */
export const ISLAND_NAME_FONT_PX = 13;
export const ISLAND_TOTAL_FONT_PX = 11.5;
export const ISLAND_NAME_GAP_PX = 6;
export const ISLAND_NAME_HEIGHT_PX = 18;
const NAME_OFFSET_PX = 12;
const NAME_DISC_CLEAR_PX = 4;
const NAME_HUB_CLEAR_PX = 30;
const NAME_INSIDE_PX = 6;
const NARROW_EM = 0.6;
const WIDE_EM = 1;

/** Members nearest the core first: capabilities, then elements, then anything folded in. */
const MEMBER_RANK: Record<MapSummaryKind, number> = { capability: 0, domain: 1, element: 2, project: 3 };

export interface IslandBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Island {
  /** The domain's node index; -1 for the hub's disc of a folder with no project. */
  node: number;
  label: string | null;
  /** Concepts it holds in the folder, drawn or not. */
  total: number;
  /** Centre and ground radius in px; `units` is the disc's radius in pitch units. */
  x: number;
  y: number;
  radius: number;
  units: number;
  /** Node indexes on it, in spiral order. */
  members: number[];
  /** Where the concepts not drawn stand, as x, y pairs. */
  specks: number[];
}

export interface IslandBridge {
  from: number;
  to: number;
  count: number;
  width: number;
  /** Neighbours meet across their gap; distant ones curve through the hub. */
  straight: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The curve's control point: the hub. Equal to the start on a straight bridge. */
  cx: number;
  cy: number;
}

export interface IslandName {
  island: number;
  box: IslandBox;
  anchor: 'start' | 'middle' | 'end';
  /** No room outside: set inside the top of its own disc. */
  inside: boolean;
}

export interface IslandLayout {
  width: number;
  height: number;
  pitch: number;
  scale: number;
  /** Members drawn as dots: the marks would be smaller than they can be read. */
  dots: boolean;
  /** Each island joined to the hub by a line: drawn only when every disc touches the hub's. */
  spokes: boolean;
  /** The hub node, or -1 for a folder with no project. */
  hubNode: number;
  hubX: number;
  hubY: number;
  /** The hub's own disc, with the concepts under no domain; its radius is 0 when it holds none. */
  hubDisc: Island;
  islands: Island[];
  /** Per node: x and y in px, and the island it stands on (-1 for the hub's disc). */
  x: Float64Array;
  y: Float64Array;
  island: Int32Array;
  /** Relations whose ends share a disc, drawn one by one. */
  relations: [number, number][];
  bridges: IslandBridge[];
  names: IslandName[];
}

/** A disc while packing, in units round the hub at the origin. */
interface PackDisc {
  x: number;
  y: number;
  r: number;
}

function discRadiusUnits(total: number, core: number): number {
  return Math.sqrt(core * core + total / Math.PI);
}

/** Where the k-th concept of a disc stands, relative to its centre, in units. */
function spiralPoint(k: number, core: number, phase: number): { x: number; y: number } {
  const radius = discRadiusUnits(k + 0.5, core);
  const angle = k * GOLDEN_ANGLE + phase;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

/** The estimated width of an island's name and total as set. */
export function islandNameWidthPx(label: string, total: number): number {
  let width = 0;
  for (const character of label) width += ((character.codePointAt(0) ?? 0) >= 0x2e80 ? WIDE_EM : NARROW_EM) * ISLAND_NAME_FONT_PX;
  return width + ISLAND_NAME_GAP_PX + String(total).length * NARROW_EM * ISLAND_TOTAL_FONT_PX;
}

export function boxesMeet(one: IslandBox, other: IslandBox): boolean {
  return one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
}

/** Whether a box comes within `clear` px of a circle. */
export function boxMeetsCircle(box: IslandBox, x: number, y: number, radius: number, clear = 0): boolean {
  const nearX = Math.max(box.left, Math.min(x, box.right));
  const nearY = Math.max(box.top, Math.min(y, box.bottom));
  return Math.hypot(nearX - x, nearY - y) < radius + clear;
}

/**
 * Places each disc in turn, biggest first: tangent to one placed disc at `ANGLE_CANDIDATES`
 * angles, or to two. A candidate scores its distance to the hub, the x axis shrunk by the box's
 * aspect, plus a penalty when a placed disc stands between it and the hub, plus the gap to each
 * placed disc weighted by how many relations join them, plus how far the area-weighted centre of
 * the islands would stand off the hub. O(k³).
 */
function packDiscs(hub: PackDisc, discs: readonly PackDisc[], order: readonly number[], affinity: Float64Array, aspect: number): void {
  const count = discs.length;
  const placed: number[] = [];
  let affinityMax = 1;
  for (const value of affinity) affinityMax = Math.max(affinityMax, value);
  const discAt = (index: number) => (index < 0 ? hub : discs[index]);
  let areaSum = 0;
  let areaX = 0;
  let areaY = 0;
  for (const current of order) {
    const disc = discs[current];
    const area = disc.r * disc.r;
    let bestX = 0;
    let bestY = 0;
    let bestScore = Infinity;
    const consider = (x: number, y: number) => {
      if (Math.hypot(hub.x - x, hub.y - y) < hub.r + disc.r + GAP_UNITS - 1e-6) return;
      for (const other of placed) if (Math.hypot(discs[other].x - x, discs[other].y - y) < discs[other].r + disc.r + GAP_UNITS - 1e-6) return;
      let score = Math.hypot(x / aspect, y);
      score += BALANCE_WEIGHT * Math.hypot((areaX + area * x) / (areaSum + area) / aspect, (areaY + area * y) / (areaSum + area));
      const lengthSquared = x * x + y * y;
      for (const other of placed) {
        const on = discs[other];
        const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (on.x * x + on.y * y) / lengthSquared));
        if (Math.hypot(on.x - t * x, on.y - t * y) < on.r * BLOCKING_SHARE) {
          score += BLOCKED_PENALTY;
          break;
        }
      }
      for (const other of placed) {
        const weight = affinity[current * count + other] / affinityMax;
        if (weight > 0) score += AFFINITY_WEIGHT * weight * (Math.hypot(discs[other].x - x, discs[other].y - y) - (discs[other].r + disc.r + GAP_UNITS));
      }
      if (score < bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    };
    const around = [-1, ...placed];
    for (const index of around) {
      const anchor = discAt(index);
      const reach = anchor.r + disc.r + GAP_UNITS;
      for (let step = 0; step < ANGLE_CANDIDATES; step += 1) {
        const angle = (step / ANGLE_CANDIDATES) * Math.PI * 2;
        consider(anchor.x + reach * Math.cos(angle), anchor.y + reach * Math.sin(angle));
      }
    }
    for (let one = 0; one < around.length; one += 1) {
      for (let two = one + 1; two < around.length; two += 1) {
        const first = discAt(around[one]);
        const second = discAt(around[two]);
        const a = first.r + disc.r + GAP_UNITS;
        const b = second.r + disc.r + GAP_UNITS;
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        const length = Math.hypot(dx, dy);
        if (length === 0 || length > a + b || length < Math.abs(a - b)) continue;
        const along = (a * a - b * b + length * length) / (2 * length);
        const across = Math.sqrt(Math.max(0, a * a - along * along));
        const ux = dx / length;
        const uy = dy / length;
        consider(first.x + ux * along - uy * across, first.y + uy * along + ux * across);
        consider(first.x + ux * along + uy * across, first.y + uy * along - ux * across);
      }
    }
    disc.x = bestX;
    disc.y = bestY;
    areaSum += area;
    areaX += area * bestX;
    areaY += area * bestY;
    placed.push(current);
  }
}

/** Every k-th of `total - drawn` places past the drawn members, at most `SPECK_MAX` overall. */
function speckPlaces(island: Island, drawn: number, core: number, phase: number, pitch: number, share: number): void {
  const rest = island.total - drawn;
  if (rest <= 0) return;
  const step = Math.max(1, Math.ceil(rest / Math.max(1, Math.floor(SPECK_MAX * share))));
  for (let k = drawn; k < island.total; k += step) {
    const point = spiralPoint(k, core, phase);
    island.specks.push(island.x + point.x * pitch, island.y + point.y * pitch);
  }
}

/**
 * Tries each name away from the hub, then above, below, right and left of its disc, keeping it off
 * every other disc, the hub, the names already set and the box's edge; failing all, it is set inside
 * the top of its own disc, or left out when even that would cover a neighbour. O(k² · tries).
 */
function placeNames(layout: IslandLayout, labels: readonly (string | null)[], hubHalfPx: number): IslandName[] {
  const names: IslandName[] = [];
  const discs = layout.hubDisc.radius > 0 ? [...layout.islands, layout.hubDisc] : layout.islands;
  const hubBox: IslandBox | null = layout.hubNode >= 0 ? { left: layout.hubX - hubHalfPx, right: layout.hubX + hubHalfPx, top: layout.hubY - hubHalfPx, bottom: layout.hubY + hubHalfPx } : null;
  layout.islands.forEach((island, index) => {
    const label = labels[index];
    if (!label) return;
    const width = islandNameWidthPx(label, island.total);
    const fromHub = Math.atan2(island.y - layout.hubY, island.x - layout.hubX);
    const away = Math.hypot(island.y - layout.hubY, island.x - layout.hubX) < 1 ? Math.PI / 2 : fromHub;
    const clear = (box: IslandBox) =>
      box.left >= 0 && box.top >= 0 && box.right <= layout.width && box.bottom <= layout.height &&
      !discs.some((disc) => disc !== island && boxMeetsCircle(box, disc.x, disc.y, disc.radius, NAME_DISC_CLEAR_PX)) &&
      !(hubBox && (boxesMeet(box, hubBox) || boxMeetsCircle(box, layout.hubX, layout.hubY, NAME_HUB_CLEAR_PX))) &&
      !names.some((name) => boxesMeet(box, name.box));
    let chosen: IslandName | null = null;
    for (const angle of [away, -Math.PI / 2, Math.PI / 2, 0, Math.PI]) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const reach = island.radius + NAME_OFFSET_PX;
      const ax = island.x + cos * reach;
      const ay = island.y + sin * reach;
      const anchor = cos > 0.45 ? 'start' : cos < -0.45 ? 'end' : 'middle';
      const left = anchor === 'start' ? ax : anchor === 'end' ? ax - width : ax - width / 2;
      const top = sin > 0.4 ? ay : sin < -0.4 ? ay - ISLAND_NAME_HEIGHT_PX : ay - ISLAND_NAME_HEIGHT_PX / 2;
      const box = { left, top, right: left + width, bottom: top + ISLAND_NAME_HEIGHT_PX };
      if (boxMeetsCircle(box, island.x, island.y, island.radius) || !clear(box)) continue;
      chosen = { island: index, box, anchor, inside: false };
      break;
    }
    if (!chosen) {
      const top = island.y - island.radius + NAME_INSIDE_PX;
      const box = { left: island.x - width / 2, right: island.x + width / 2, top, bottom: top + ISLAND_NAME_HEIGHT_PX };
      /* A name wider than its own small disc would spill onto a neighbour: it goes unnamed rather than cover one. */
      if (!clear(box)) return;
      chosen = { island: index, box, anchor: 'middle', inside: true };
    }
    names.push(chosen);
  });
  return names;
}

/**
 * Lays out a summary as islands in a `width` x `height` box. `hubHalfPx` is the hub mark's half
 * extent at scale 1, so names keep clear of it. O(n + e + k³).
 */
export function islandScene(picture: MapSummaryPicture, width: number, height: number, hubHalfPx = 0): IslandLayout {
  const count = picture.nodes.length;
  const parentOf = new Int32Array(count).fill(-1);
  for (let edge = 0; edge < picture.treeEdgeCount; edge += 1) {
    const [parent, child] = picture.edges[edge];
    if (parentOf[child] === -1) parentOf[child] = parent;
  }
  const hubNode = count > 0 && picture.nodes[0].kind === 'project' && parentOf[0] === -1 ? 0 : -1;
  const isFirstRing = (index: number) => index !== hubNode && (parentOf[index] === -1 || parentOf[index] === hubNode);

  /* Drawn concepts under each first-ring concept; the reader guarantees a parent precedes its child. */
  const root = new Int32Array(count).fill(-1);
  const drawnUnder = new Int32Array(count);
  for (let index = 0; index < count; index += 1) {
    if (index === hubNode) continue;
    root[index] = isFirstRing(index) ? index : root[parentOf[index]];
    if (root[index] !== index && root[index] >= 0) drawnUnder[root[index]] += 1;
  }

  const candidates: { node: number; total: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    if (!isFirstRing(index) || picture.nodes[index].kind !== 'domain') continue;
    if (picture.held && !picture.held.has(index)) continue;
    candidates.push({ node: index, total: Math.max(drawnUnder[index], picture.held?.get(index) ?? 0) });
  }
  candidates.sort((one, other) => other.total - one.total || one.node - other.node);
  const kept = candidates.slice(0, ISLAND_MAX);
  const islandOfRoot = new Map<number, number>();
  kept.forEach((candidate, island) => islandOfRoot.set(candidate.node, island));

  const islandOf = new Int32Array(count).fill(-1);
  const islands: Island[] = kept.map((candidate) => ({ node: candidate.node, label: picture.labels.get(candidate.node) ?? null, total: candidate.total, x: 0, y: 0, radius: 0, units: 0, members: [], specks: [] }));
  const hubDisc: Island = { node: hubNode, label: null, total: 0, x: 0, y: 0, radius: 0, units: 0, members: [], specks: [] };
  for (let index = 0; index < count; index += 1) {
    if (index === hubNode) continue;
    const island = islandOfRoot.get(root[index]);
    if (island === undefined) {
      hubDisc.members.push(index);
      continue;
    }
    islandOf[index] = island;
    if (index !== islands[island].node) islands[island].members.push(index);
  }
  const byRank = (one: number, other: number) => MEMBER_RANK[picture.nodes[one].kind] - MEMBER_RANK[picture.nodes[other].kind] || one - other;
  for (const island of islands) island.members.sort(byRank);
  hubDisc.members.sort(byRank);
  const conceptTotal = picture.counts.project + picture.counts.domain + picture.counts.capability + picture.counts.element;
  const elsewhere = islands.reduce((sum, island) => sum + 1 + island.total, hubNode >= 0 ? 1 : 0);
  hubDisc.total = picture.held ? Math.max(hubDisc.members.length, conceptTotal - elsewhere) : hubDisc.members.length;

  /* Relations across islands, as a k x k table of counts. */
  const k = islands.length;
  const affinity = new Float64Array(k * k);
  const relations: [number, number][] = [];
  for (let edge = picture.treeEdgeCount; edge < picture.edges.length; edge += 1) {
    const [from, to] = picture.edges[edge];
    const one = islandOf[from];
    const other = islandOf[to];
    if (one === other) relations.push([from, to]);
    else if (one >= 0 && other >= 0) {
      affinity[one * k + other] += 1;
      affinity[other * k + one] += 1;
    }
  }

  const hubPack: PackDisc = { x: 0, y: 0, r: hubDisc.total > 0 ? discRadiusUnits(hubDisc.total, HUB_CORE_UNITS) : HUB_ALONE_UNITS };
  const packs: PackDisc[] = islands.map((island) => ({ x: 0, y: 0, r: discRadiusUnits(island.total, ISLAND_CORE_UNITS) }));
  const order = packs.map((_, index) => index).sort((one, other) => packs[other].r - packs[one].r || one - other);
  packDiscs(hubPack, packs, order, affinity, Math.min(MAX_ASPECT, Math.max(1, width / Math.max(1, height))));

  /* The hub stands at the box's centre, as in every other picture, so a swap never shows two hubs. */
  let reachX = hubPack.r;
  let reachY = hubPack.r;
  for (const pack of packs) {
    reachX = Math.max(reachX, Math.abs(pack.x) + pack.r);
    reachY = Math.max(reachY, Math.abs(pack.y) + pack.r);
  }
  const roomX = k > 0 ? Math.min(NAME_ROOM_MAX_PX, width * NAME_ROOM_SHARE) : BARE_ROOM_PX;
  const pitch = Math.max(1, Math.min(MAX_PITCH_PX, (width - 2 * roomX) / (2 * reachX), (height - 2 * ROOM_Y_PX) / (2 * reachY)));
  const scale = Math.min(MAX_MARK_SCALE, Math.max(MIN_MARK_SCALE, pitch / MARK_PITCH_PX));
  const dots = pitch / MARK_PITCH_PX < MIN_MARK_SCALE;
  const groundPad = (dots ? DOT_HALF_PX : MEMBER_HALF_PX) * scale + GROUND_AIR_PX;
  const centreX = hubPack.x;
  const centreY = hubPack.y;
  const toX = (units: number) => width / 2 + (units - centreX) * pitch;
  const toY = (units: number) => height / 2 + (units - centreY) * pitch;

  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const hubX = toX(hubPack.x);
  const hubY = toY(hubPack.y);
  const speckShare = (island: Island) => (conceptTotal > 0 ? island.total / conceptTotal : 0);
  const settle = (island: Island, pack: PackDisc, core: number, phase: number) => {
    island.x = toX(pack.x);
    island.y = toY(pack.y);
    island.units = pack.r;
    island.radius = island.members.length > 0 || island.total > 0 ? pack.r * pitch + groundPad : 0;
    island.members.forEach((member, order) => {
      const point = spiralPoint(order, core, phase);
      x[member] = island.x + point.x * pitch;
      y[member] = island.y + point.y * pitch;
    });
    speckPlaces(island, island.members.length, core, phase, pitch, speckShare(island));
  };
  islands.forEach((island, index) => {
    settle(island, packs[index], ISLAND_CORE_UNITS, Math.atan2(packs[index].y, packs[index].x));
    x[island.node] = island.x;
    y[island.node] = island.y;
  });
  settle(hubDisc, hubPack, HUB_CORE_UNITS, 0);
  if (hubNode >= 0) {
    x[hubNode] = hubX;
    y[hubNode] = hubY;
  }

  const spokes = hubNode >= 0 && k > 0 && packs.every((pack) => Math.hypot(pack.x - hubPack.x, pack.y - hubPack.y) - pack.r - hubPack.r < SPOKE_GAP_UNITS);

  const bridges: IslandBridge[] = [];
  for (let one = 0; one < k; one += 1) {
    for (let other = one + 1; other < k; other += 1) {
      const relationCount = affinity[one * k + other];
      if (relationCount === 0) continue;
      const a = islands[one];
      const b = islands[other];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy) || 1;
      const bridgeWidth = Math.min(MAX_BRIDGE_WIDTH, 1 + Math.log2(relationCount));
      if (length - a.radius - b.radius < STRAIGHT_BRIDGE_PITCHES * pitch) {
        const x1 = a.x + (dx / length) * (a.radius - BRIDGE_ENTRY_PX);
        const y1 = a.y + (dy / length) * (a.radius - BRIDGE_ENTRY_PX);
        bridges.push({ from: one, to: other, count: relationCount, width: bridgeWidth, straight: true, x1, y1, x2: b.x - (dx / length) * (b.radius - BRIDGE_ENTRY_PX), y2: b.y - (dy / length) * (b.radius - BRIDGE_ENTRY_PX), cx: x1, cy: y1 });
        continue;
      }
      if (!spokes) continue;
      const toHubA = Math.hypot(hubX - a.x, hubY - a.y) || 1;
      const toHubB = Math.hypot(hubX - b.x, hubY - b.y) || 1;
      bridges.push({
        from: one, to: other, count: relationCount, width: bridgeWidth, straight: false,
        x1: a.x + ((hubX - a.x) / toHubA) * (a.radius + BRIDGE_CLEAR_PX),
        y1: a.y + ((hubY - a.y) / toHubA) * (a.radius + BRIDGE_CLEAR_PX),
        x2: b.x + ((hubX - b.x) / toHubB) * (b.radius + BRIDGE_CLEAR_PX),
        y2: b.y + ((hubY - b.y) / toHubB) * (b.radius + BRIDGE_CLEAR_PX),
        cx: hubX, cy: hubY,
      });
    }
  }

  const layout: IslandLayout = { width, height, pitch, scale, dots, spokes, hubNode, hubX, hubY, hubDisc, islands, x, y, island: islandOf, relations, bridges, names: [] };
  layout.names = placeNames(layout, islands.map((island) => island.label), hubHalfPx * scale);
  return layout;
}
