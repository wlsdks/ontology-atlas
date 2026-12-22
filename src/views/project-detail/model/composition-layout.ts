import { compareTreemapItems, fitTreemap, type Box, type TreemapFloor, type TreemapItem } from "@/shared/lib/treemap/binary-treemap";
import type { DomainCompositionRow, DomainElement } from "./domain-composition";

/**
 * Geometry of the composition map at a 16px root, each mirroring a rem spacing the map is drawn
 * with; `compositionMetrics` scales them with the reader's text size. Borders sit inside the pads.
 */
const BASE = {
  domainGap: 8,
  domainPadX: 10,
  /** A 10px pad, the 24px header, then 8px to the first group. */
  domainTop: 42,
  domainBottom: 10,
  columnGap: 8,
  groupGap: 8,
  /** 6px inside the group's 1px border. */
  groupPad: 7,
  tileGap: 6,
  /** A tile carries its name and one fact; a chip only its name. */
  tileHeight: { tiles: 56, chips: 28 },
  tileMinWidth: 128,
} as const;
/** More rows of domains than this read as a list, not a map; the rest fold. */
const MAX_ROWS = 4;
/** A domain names at least this many concepts, or all of them, wherever the page can give it the height. */
const NAMED_AT_LEAST = 6;
/** One pixel of slack, so rounding an edge never leaves a tile under its floor. */
const ROUNDING_PX = 1;

export type TileMode = keyof typeof BASE.tileHeight;
const MODES: readonly TileMode[] = ["tiles", "chips"];

export interface CompositionMetrics {
  domainGap: number;
  domainPadX: number;
  domainTop: number;
  domainBottom: number;
  columnGap: number;
  groupGap: number;
  groupPad: number;
  tileGap: number;
  tileHeight: Record<TileMode, number>;
  tileMinWidth: number;
  /** The narrowest domain column: its pads, one group's pads and one tile. */
  domainFloor: TreemapFloor;
  /** The shortest row of domains: header, pads and one group of one chip. */
  rowFloor: number;
}

/** The map's geometry at `remScale` (root font size over 16px: 1, 1.125 or 1.25). */
export function compositionMetrics(remScale = 1): CompositionMetrics {
  const at = (px: number) => px * remScale;
  const metrics = {
    domainGap: at(BASE.domainGap),
    domainPadX: at(BASE.domainPadX),
    domainTop: at(BASE.domainTop),
    domainBottom: at(BASE.domainBottom),
    columnGap: at(BASE.columnGap),
    groupGap: at(BASE.groupGap),
    groupPad: at(BASE.groupPad),
    tileGap: at(BASE.tileGap),
    tileHeight: { tiles: at(BASE.tileHeight.tiles), chips: at(BASE.tileHeight.chips) },
    tileMinWidth: at(BASE.tileMinWidth),
  };
  return {
    ...metrics,
    domainFloor: { width: Math.ceil(2 * metrics.domainPadX + 2 * metrics.groupPad + metrics.tileMinWidth) + ROUNDING_PX, height: 0 },
    rowFloor: Math.ceil(metrics.domainTop + metrics.domainBottom + 2 * metrics.groupPad + metrics.tileHeight.chips),
  };
}

export interface CompositionCell {
  /** The capability's id, or `<domain id>#loose` for the elements a domain holds outside any capability. */
  id: string;
  capabilityId: string | null;
  title: string;
  docSlug: string | null;
  /** Every element under it, as the census counts them; its label says this many. */
  elementCount: number;
  /** The concepts it stands for in the census: the capability plus the elements no nested capability counts. */
  weight: number;
  elements: readonly DomainElement[];
}

export interface TileLayout {
  conceptId: string;
  role: "capability" | "element";
  title: string;
  box: Box;
}

/** A capability's tile across the group's width, then its elements' tiles in the group's columns. */
export interface GroupLayout {
  kind: "group";
  cell: CompositionCell;
  box: Box;
  tiles: TileLayout[];
  /** Elements of this group the domain's fold holds instead. */
  hiddenElements: number;
}

/** What a domain had no room to draw, standing as one chip that says how many concepts it holds. */
export interface FoldedConceptsLayout {
  kind: "folded";
  id: string;
  box: Box;
  /** Every cell with at least one hidden concept, in the domain's order. */
  cells: CompositionCell[];
  concepts: number;
}

export type GroupSlot = GroupLayout | FoldedConceptsLayout;

export interface DomainLayout {
  kind: "domain";
  domain: DomainCompositionRow;
  /** The census total the header says. */
  value: number;
  box: Box;
  slots: GroupSlot[];
}

/** The domains too narrow to draw, standing as one "+N domains" column; its area counts their concepts. */
export interface FoldedDomainsLayout {
  kind: "folded-domains";
  id: string;
  box: Box;
  domains: DomainCompositionRow[];
  concepts: number;
}

export type BlockLayout = DomainLayout | FoldedDomainsLayout;

export interface CompositionLayout {
  blocks: BlockLayout[];
  /** The map's drawn height, at most the height it was given. */
  height: number;
  mode: TileMode;
}

export const foldedDomainsId = (row: number) => `#more-domains-${row}`;
export const foldedCellsId = (domainId: string) => `${domainId}#more`;

/** One cell per capability, plus one for the elements a domain holds outside any capability. */
export function compositionCells(domain: DomainCompositionRow, looseTitle: string): CompositionCell[] {
  const cells: CompositionCell[] = domain.capabilities.map((capability) => ({
    id: capability.id,
    capabilityId: capability.id,
    title: capability.title,
    docSlug: capability.docSlug,
    elementCount: capability.elementCount,
    weight: 1 + capability.ownElementCount,
    elements: capability.elements,
  }));
  if (domain.looseElements.length > 0) {
    cells.push({
      id: `${domain.id}#loose`,
      capabilityId: null,
      title: looseTitle,
      docSlug: null,
      elementCount: domain.looseElements.length,
      weight: domain.looseElements.length,
      elements: domain.looseElements,
    });
  }
  return cells;
}

/** The tiles a cell draws when nothing of it folds: its capability, then its direct elements. */
export function tilesOf(cell: CompositionCell): number {
  return (cell.capabilityId === null ? 0 : 1) + cell.elements.length;
}

type DomainEntry = { domain: DomainCompositionRow } | { folded: DomainCompositionRow[] };
interface Column {
  item: TreemapItem<DomainEntry>;
  x: number;
  width: number;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const domainWeight = (domain: DomainCompositionRow) => Math.max(1, domain.total);
const groupHeight = (rows: number, mode: TileMode, metrics: CompositionMetrics) =>
  2 * metrics.groupPad + rows * metrics.tileHeight[mode] + Math.max(0, rows - 1) * metrics.tileGap;

/**
 * The project's map: domains as columns, as wide as their share of the concepts, in up to four rows,
 * every concept one tile of one size, so counting tiles counts concepts. A capability's tile spans
 * its group, its elements' tiles sit under it. When the window is short, tiles first drop their fact
 * line (chips); then each domain folds what it cannot draw into one chip, and a row folds domains
 * narrower than the floor into "+N domains" (`fitTreemap` on a one-row strip). The arrangement
 * leaving the fewest domains under `NAMED_AT_LEAST` names wins, then the one drawing the most
 * concepts (a domain's own header counting as one), then tiles over chips, then fewer rows.
 * O(R · (D log² D + T·k·log T)) for R ≤ 4 row counts, D domains, T tiles and k columns per domain.
 */
export function layoutComposition(
  domains: readonly DomainCompositionRow[],
  area: { width: number; height: number },
  looseTitle: string,
  metrics: CompositionMetrics = compositionMetrics(),
): CompositionLayout {
  if (domains.length === 0 || area.width <= 0) return { blocks: [], height: 0, mode: "tiles" };
  const sorted = sortedDomains(domains);
  const cellsById = new Map(domains.map((domain) => [domain.id, compositionCells(domain, looseTitle)] as const));

  let best: { unnamed: number; hidden: number; modeRank: number; build: () => CompositionLayout } | null = null;
  for (let rowCount = 1; rowCount <= Math.min(MAX_ROWS, sorted.length); rowCount += 1) {
    const room = area.height - (rowCount - 1) * metrics.domainGap;
    if (rowCount > 1 && room < rowCount * metrics.rowFloor) break;
    const rows = domainRows(sorted, rowCount, area.width, metrics);
    for (const [modeRank, mode] of MODES.entries()) {
      const needs = rowNeeds(rows, cellsById, mode, metrics);
      const fits = sum(needs) <= room;
      const isLast = modeRank === MODES.length - 1;
      if (!fits && !isLast) continue;
      const naming = rowNeeds(rows, cellsById, mode, metrics, NAMED_AT_LEAST);
      const floors = sum(naming) <= room ? naming : naming.map(() => metrics.rowFloor);
      const heights = fits ? needs : shareHeights(needs, floors, room);
      const build = () => buildLayout(rows, heights, cellsById, mode, metrics);
      const drawn = build();
      const candidate = { unnamed: unnamedDomains(drawn), hidden: hiddenConcepts(drawn), modeRank, build };
      if (!best || (candidate.unnamed - best.unnamed || candidate.hidden - best.hidden || candidate.modeRank - best.modeRank) < 0) best = candidate;
      break;
    }
  }
  return best!.build();
}

/**
 * The smallest height at which every domain the width has room for names `NAMED_AT_LEAST` concepts,
 * or all of them when it holds fewer, on chips. O(R · D · T·k) as `layoutComposition`.
 */
export function namingHeight(domains: readonly DomainCompositionRow[], width: number, looseTitle: string, metrics: CompositionMetrics = compositionMetrics()): number {
  if (domains.length === 0 || width <= 0) return 0;
  const sorted = sortedDomains(domains);
  const cellsById = new Map(domains.map((domain) => [domain.id, compositionCells(domain, looseTitle)] as const));
  let best: { folded: number; height: number } | null = null;
  for (let rowCount = 1; rowCount <= Math.min(MAX_ROWS, sorted.length); rowCount += 1) {
    const rows = domainRows(sorted, rowCount, width, metrics);
    const folded = sum(rows.flat().map((column) => ("folded" in column.item.data ? column.item.data.folded.length : 0)));
    const height = sum(rowNeeds(rows, cellsById, "chips", metrics, NAMED_AT_LEAST)) + (rowCount - 1) * metrics.domainGap;
    if (!best || (folded - best.folded || height - best.height) < 0) best = { folded, height };
  }
  return best!.height;
}

/** The domains the layout names fewer than `NAMED_AT_LEAST` concepts of, and not all, a folded domain included. O(blocks + tiles). */
export function unnamedDomains(layout: CompositionLayout): number {
  let unnamed = 0;
  for (const block of layout.blocks) {
    if (block.kind === "folded-domains") {
      unnamed += block.domains.length;
      continue;
    }
    const named = sum(block.slots.map((slot) => (slot.kind === "group" ? slot.tiles.length : 0)));
    if (named < NAMED_AT_LEAST && block.slots.some((slot) => slot.kind === "folded")) unnamed += 1;
  }
  return unnamed;
}

const sortedDomains = (domains: readonly DomainCompositionRow[]) =>
  domains
    .map((domain): TreemapItem<DomainEntry> => ({ value: domainWeight(domain), key: `${domain.title}\u0000${domain.id}`, data: { domain } }))
    .sort(compareTreemapItems);

function domainRows(sorted: readonly TreemapItem<DomainEntry>[], rowCount: number, width: number, metrics: CompositionMetrics): Column[][] {
  const perRow = Math.max(1, Math.floor((width + metrics.domainGap) / (metrics.domainFloor.width + metrics.domainGap)));
  return chunkRows(sorted, rowCount, perRow).map((row, index) => stripColumns(row, width, index, metrics));
}

/** Each row's height with every concept drawn, or with `named` per domain and the rest in its fold. */
const rowNeeds = (rows: readonly Column[][], cellsById: ReadonlyMap<string, CompositionCell[]>, mode: TileMode, metrics: CompositionMetrics, named = Number.POSITIVE_INFINITY) =>
  rows.map((row) => Math.max(...row.map((column) => columnNeed(column, cellsById, mode, metrics, named))));

/** Every concept a fold stands for, a folded domain itself included, summed over the layout. O(blocks + slots). */
export function hiddenConcepts(layout: CompositionLayout): number {
  let hidden = 0;
  for (const block of layout.blocks) {
    if (block.kind === "folded-domains") hidden += block.concepts + block.domains.length;
    else for (const slot of block.slots) if (slot.kind === "folded") hidden += slot.concepts;
  }
  return hidden;
}

/**
 * `rowCount` contiguous runs of the sorted domains, as even in count as they divide; when more
 * domains wait than the rows hold at `perRow` each, the rows above fill up and the last row takes
 * the rest, which its strip folds.
 */
function chunkRows<T>(sorted: readonly T[], rowCount: number, perRow: number): T[][] {
  if (sorted.length > rowCount * perRow) {
    return Array.from({ length: rowCount }, (_, row) => sorted.slice(row * perRow, row === rowCount - 1 ? sorted.length : (row + 1) * perRow));
  }
  return Array.from({ length: rowCount }, (_, row) =>
    sorted.slice(Math.floor((row * sorted.length) / rowCount), Math.floor(((row + 1) * sorted.length) / rowCount)),
  );
}

/**
 * Domain columns across one row, each as wide as its share of the row's concepts: a treemap of a
 * strip one pixel tall cuts only across its width. A column under the floor folds with the rest.
 */
function stripColumns(row: readonly TreemapItem<DomainEntry>[], width: number, rowIndex: number, metrics: CompositionMetrics): Column[] {
  const fitted = fitTreemap<DomainEntry>(row, { x: 0, y: 0, width, height: 1 }, {
    floor: metrics.domainFloor,
    gapPx: metrics.domainGap,
    fold: (hidden) => ({
      value: sum(hidden.map((item) => item.value)),
      key: foldedDomainsId(rowIndex),
      data: { folded: hidden.flatMap((item) => ("folded" in item.data ? item.data.folded : [item.data.domain])) },
    }),
  });
  return fitted.rects.map(({ item, box }) => ({ item, x: box.x, width: box.width }));
}

function columnNeed(column: Column, cellsById: ReadonlyMap<string, CompositionCell[]>, mode: TileMode, metrics: CompositionMetrics, named: number): number {
  if ("folded" in column.item.data) return metrics.rowFloor;
  const inner = innerWidth(column.width, metrics);
  const height = packedHeight(cellsById.get(column.item.data.domain.id)!, inner, mode, metrics, named);
  return Math.max(metrics.rowFloor, Math.ceil(metrics.domainTop + height + metrics.domainBottom));
}

const innerWidth = (columnWidth: number, metrics: CompositionMetrics) => Math.max(0, columnWidth - 2 * metrics.domainPadX);

/**
 * Row heights that fit `room`: each between its floor and its need, all at the one level that fills
 * the room, so a row that needs less leaves the rest to the others. O(r log room).
 */
function shareHeights(needs: readonly number[], floors: readonly number[], room: number): number[] {
  const at = (level: number) => needs.map((need, index) => Math.max(floors[index], Math.min(need, level)));
  let low = 0;
  let high = Math.max(...needs);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (sum(at(middle)) <= room) low = middle;
    else high = middle - 1;
  }
  return at(low);
}

function buildLayout(
  rows: readonly Column[][],
  heights: readonly number[],
  cellsById: ReadonlyMap<string, CompositionCell[]>,
  mode: TileMode,
  metrics: CompositionMetrics,
): CompositionLayout {
  const blocks: BlockLayout[] = [];
  let y = 0;
  rows.forEach((row, rowIndex) => {
    const height = heights[rowIndex];
    for (const column of row) {
      const box: Box = { x: column.x, y, width: column.width, height };
      if ("folded" in column.item.data) {
        blocks.push({ kind: "folded-domains", id: column.item.key, box, domains: column.item.data.folded, concepts: column.item.value });
        continue;
      }
      const { domain } = column.item.data;
      const inner: { x: number; y: number; width: number } = { x: box.x + metrics.domainPadX, y: box.y + metrics.domainTop, width: innerWidth(box.width, metrics) };
      const limit = height - metrics.domainTop - metrics.domainBottom;
      const packed = packDomain(cellsById.get(domain.id)!, inner, limit, mode, metrics, foldedCellsId(domain.id));
      blocks.push({ kind: "domain", domain, value: domain.total, box, slots: packed.slots });
    }
    y += height + metrics.domainGap;
  });
  return { blocks, height: Math.max(0, y - metrics.domainGap), mode };
}

interface Packed {
  slots: GroupSlot[];
  /** Content height from the first group's top to the last group's bottom. */
  height: number;
}

/**
 * A domain's groups on a skyline of `k` columns: each group, in the domain's order, takes the span
 * its elements fill and the columns where that span's skyline is lowest. Within `limit`, the most
 * concepts that leave room for the fold are drawn, found by a binary search over the concept budget
 * verified downwards (feasibility is nearly monotone). A fold always holds two or more concepts.
 * O(T·k·log T) for T tiles.
 */
function packDomain(
  cells: readonly CompositionCell[],
  inner: { x: number; y: number; width: number },
  limit: number,
  mode: TileMode,
  metrics: CompositionMetrics,
  foldId: string,
): Packed {
  const { total, attempt } = domainPacking(cells, inner, mode, metrics, foldId);
  const fits = (packed: Packed) => packed.height <= limit + 0.5;
  const whole = attempt(total);
  if (total < 2 || fits(whole)) return whole;
  // Budgets that leave a fold of two or more: 0 … total − 2.
  let high = total - 2;
  let low = Math.min(NAMED_AT_LEAST, high);
  if (!fits(attempt(low))) low = 0;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (fits(attempt(middle))) low = middle;
    else high = middle - 1;
  }
  for (let budget = low; budget > 0; budget -= 1) {
    const packed = attempt(budget);
    if (fits(packed)) return packed;
  }
  return attempt(0);
}

/** A domain's height with `named` concepts drawn and the rest folded, or with all when a fold would hold one. */
function packedHeight(cells: readonly CompositionCell[], width: number, mode: TileMode, metrics: CompositionMetrics, named: number): number {
  const { total, attempt } = domainPacking(cells, { x: 0, y: 0, width }, mode, metrics, "");
  return attempt(named > total - 2 ? total : named).height;
}

/** The skyline packing of one domain, for any budget of concepts drawn. */
function domainPacking(
  cells: readonly CompositionCell[],
  inner: { x: number; y: number; width: number },
  mode: TileMode,
  metrics: CompositionMetrics,
  foldId: string,
): { total: number; attempt: (budget: number) => Packed } {
  const columnUnit = metrics.tileMinWidth + 2 * metrics.groupPad + ROUNDING_PX;
  const k = Math.max(1, Math.floor((inner.width + metrics.columnGap) / (columnUnit + metrics.columnGap)));
  const columnWidth = (inner.width - (k - 1) * metrics.columnGap) / k;
  const total = sum(cells.map(tilesOf));

  const attempt = (budget: number): Packed => {
    const skyline = new Array<number>(k).fill(0);
    const slots: GroupSlot[] = [];
    const hiddenCells: CompositionCell[] = [];
    let left = budget;
    for (const cell of cells) {
      const tiles = tilesOf(cell);
      const shown = Math.min(tiles, left);
      left -= shown;
      if (shown < tiles) hiddenCells.push(cell);
      if (shown === 0) continue;
      const hasCapability = cell.capabilityId !== null;
      const shownElements = shown - (hasCapability ? 1 : 0);
      const span = Math.min(k, Math.max(1, shownElements));
      const rows = (hasCapability ? 1 : 0) + Math.ceil(shownElements / span);
      const { offset, top } = lowestRun(skyline, span);
      const box: Box = {
        x: inner.x + offset * (columnWidth + metrics.columnGap),
        y: inner.y + top,
        width: span * columnWidth + (span - 1) * metrics.columnGap,
        height: groupHeight(rows, mode, metrics),
      };
      for (let column = offset; column < offset + span; column += 1) skyline[column] = top + box.height + metrics.groupGap;
      slots.push({ kind: "group", cell, box: snap(box), tiles: groupTiles(cell, box, shownElements, span, mode, metrics), hiddenElements: cell.elements.length - shownElements });
    }
    let height = Math.max(0, Math.max(...skyline) - metrics.groupGap);
    if (budget < total) {
      const { offset, top } = lowestRun(skyline, 1);
      const box: Box = {
        x: inner.x + offset * (columnWidth + metrics.columnGap) + metrics.groupPad,
        y: inner.y + top + metrics.groupPad,
        width: columnWidth - 2 * metrics.groupPad,
        height: metrics.tileHeight[mode],
      };
      slots.push({ kind: "folded", id: foldId, box: snap(box), cells: hiddenCells, concepts: total - budget });
      height = Math.max(height, top + groupHeight(1, mode, metrics));
    }
    return { slots, height };
  };
  return { total, attempt };
}

/** The leftmost run of `span` columns whose highest skyline is lowest. O(k·span). */
function lowestRun(skyline: readonly number[], span: number): { offset: number; top: number } {
  let best = { offset: 0, top: Number.POSITIVE_INFINITY };
  for (let offset = 0; offset + span <= skyline.length; offset += 1) {
    const top = Math.max(...skyline.slice(offset, offset + span));
    if (top < best.top) best = { offset, top };
  }
  return best;
}

function groupTiles(cell: CompositionCell, box: Box, shownElements: number, span: number, mode: TileMode, metrics: CompositionMetrics): TileLayout[] {
  const tileHeight = metrics.tileHeight[mode];
  const x = box.x + metrics.groupPad;
  const width = box.width - 2 * metrics.groupPad;
  const tiles: TileLayout[] = [];
  let y = box.y + metrics.groupPad;
  if (cell.capabilityId !== null) {
    tiles.push({ conceptId: cell.capabilityId, role: "capability", title: cell.title, box: snap({ x, y, width, height: tileHeight }) });
    y += tileHeight + metrics.tileGap;
  }
  const elementWidth = (width - (span - 1) * metrics.tileGap) / span;
  cell.elements.slice(0, shownElements).forEach((element, index) => {
    const column = index % span;
    const row = Math.floor(index / span);
    tiles.push({
      conceptId: element.id,
      role: "element",
      title: element.title,
      box: snap({ x: x + column * (elementWidth + metrics.tileGap), y: y + row * (tileHeight + metrics.tileGap), width: elementWidth, height: tileHeight }),
    });
  });
  return tiles;
}

/** Each edge rounded on its own, so neighbours keep whole-pixel gaps. */
function snap(box: Box): Box {
  const x = Math.round(box.x);
  const y = Math.round(box.y);
  return { x, y, width: Math.round(box.x + box.width) - x, height: Math.round(box.y + box.height) - y };
}

/** The drawn slot a selection lives in: the group itself, or the fold that holds it. O(slots). */
export function slotOf(layout: CompositionLayout, cellId: string): { slotId: string; domainId: string | null } | null {
  for (const block of layout.blocks) {
    if (block.kind === "folded-domains") {
      if (block.id === cellId || block.domains.some((domain) => domain.id === cellId || cellIdsOf(domain).includes(cellId))) {
        return { slotId: block.id, domainId: null };
      }
      continue;
    }
    for (const slot of block.slots) {
      if (slot.kind === "group" && slot.cell.id === cellId) return { slotId: cellId, domainId: block.domain.id };
    }
    for (const slot of block.slots) {
      if (slot.kind === "folded" && (slot.id === cellId || slot.cells.some((cell) => cell.id === cellId))) return { slotId: slot.id, domainId: block.domain.id };
    }
  }
  return null;
}

function cellIdsOf(domain: DomainCompositionRow): string[] {
  return [...domain.capabilities.map((capability) => capability.id), ...(domain.looseElements.length > 0 ? [`${domain.id}#loose`] : [])];
}
