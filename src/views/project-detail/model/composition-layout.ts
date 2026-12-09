import { fitTreemap, type Box, type TreemapFloor, type TreemapItem } from "@/shared/lib/treemap/binary-treemap";
import type { DomainCompositionRow, DomainElement } from "./domain-composition";

/**
 * Geometry of the composition map at a 16px root, each mirroring a rem spacing the cells are drawn
 * with; `compositionMetrics` scales them with the reader's text size. Borders stay 1px.
 */
const BASE = {
  domainGap: 6,
  domainHeader: 32,
  domainInset: 6,
  cellGap: 4,
  /** Cell padding, 7px by 8px. */
  cellPadY: 7,
  cellPadX: 8,
  glyphColumn: { body: 18, label: 17 },
  leading: { body: 20, label: 16 },
  stackedGlyph: 15,
  elementsTop: 6,
  nameRow: 18,
  mark: 9,
  markGap: 3,
  moreLabel: 22,
  /** Below either, the cell's name drops to `text-label`. */
  smallWidth: 120,
  smallHeight: 64,
  /** Below this the glyph sits above the name. */
  stackedWidth: 84,
  /** Element names need this width; narrower cells draw one mark per element. */
  namesMinWidth: 118,
  /** The legibility floor: no cell is drawn smaller, and a block holds at least one such cell. */
  cellFloor: { width: 64, height: 40 },
  blockMinWidth: 96,
} as const;
const BORDER_PX = 1;
const MAX_TITLE_LINES = 3;

export type CellTextSize = keyof typeof BASE.leading;
/** Width in pixels of `text` set in the cell's name type at `size`; the UI measures with a canvas. */
export type MeasureText = (text: string, size: CellTextSize) => number;

export interface CompositionMetrics {
  domainGap: number;
  domainHeader: number;
  domainInset: number;
  cellGap: number;
  cellPadY: number;
  cellPadX: number;
  glyphColumn: Record<CellTextSize, number>;
  leading: Record<CellTextSize, number>;
  stackedGlyph: number;
  elementsTop: number;
  nameRow: number;
  mark: number;
  markGap: number;
  moreLabel: number;
  smallWidth: number;
  smallHeight: number;
  stackedWidth: number;
  namesMinWidth: number;
  cellFloor: TreemapFloor;
  blockFloor: TreemapFloor;
}

/** The map's geometry at `remScale` (root font size over 16px: 1, 1.125 or 1.25). */
export function compositionMetrics(remScale = 1): CompositionMetrics {
  const at = (px: number) => px * remScale;
  const cellFloor = { width: at(BASE.cellFloor.width), height: at(BASE.cellFloor.height) };
  const domainHeader = at(BASE.domainHeader);
  const domainInset = at(BASE.domainInset);
  return {
    domainGap: at(BASE.domainGap),
    domainHeader,
    domainInset,
    cellGap: at(BASE.cellGap),
    cellPadY: at(BASE.cellPadY) + BORDER_PX,
    cellPadX: at(BASE.cellPadX) + BORDER_PX,
    glyphColumn: { body: at(BASE.glyphColumn.body), label: at(BASE.glyphColumn.label) },
    leading: { body: at(BASE.leading.body), label: at(BASE.leading.label) },
    stackedGlyph: at(BASE.stackedGlyph),
    elementsTop: at(BASE.elementsTop),
    nameRow: at(BASE.nameRow),
    mark: at(BASE.mark),
    markGap: at(BASE.markGap),
    moreLabel: at(BASE.moreLabel),
    smallWidth: at(BASE.smallWidth),
    smallHeight: at(BASE.smallHeight),
    stackedWidth: at(BASE.stackedWidth),
    namesMinWidth: at(BASE.namesMinWidth),
    cellFloor,
    // One pixel over header, insets and a floor cell, so rounding never leaves its cell short.
    blockFloor: {
      width: Math.ceil(Math.max(at(BASE.blockMinWidth), domainInset * 2 + cellFloor.width)) + 1,
      height: Math.ceil(domainHeader + domainInset + cellFloor.height) + 1,
    },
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
  /** Its area: the capability plus the elements no nested capability's cell already counts. */
  weight: number;
  elements: readonly DomainElement[];
}

export interface CellLayout {
  kind: "cell";
  cell: CompositionCell;
  box: Box;
  size: CellTextSize;
  /** The glyph sits above the name. */
  stacked: boolean;
  /** Lines the name may wrap to; 1 with `nowrap` ellipsizes a name whose longest word does not fit. */
  titleLines: number;
  nowrap: boolean;
  /** The name needs more lines than it gets, so the cell carries it whole in a tooltip. */
  truncated: boolean;
  elements: "names" | "marks" | "none";
  /** How many elements the cell draws; the rest is `moreCount`. */
  elementsShown: number;
  moreCount: number;
}

/** The cells too small to draw, standing as one "+N" cell whose area is their concepts. */
export interface FoldedCellsLayout {
  kind: "folded";
  id: string;
  box: Box;
  cells: CompositionCell[];
  concepts: number;
}

export type CellSlot = CellLayout | FoldedCellsLayout;

export interface DomainLayout {
  kind: "domain";
  domain: DomainCompositionRow;
  /** The census total the header says. */
  value: number;
  box: Box;
  cells: CellSlot[];
}

/** The domains too small to draw, standing as one "+N domains" block whose area is their concepts. */
export interface FoldedDomainsLayout {
  kind: "folded-domains";
  id: string;
  box: Box;
  domains: DomainCompositionRow[];
  concepts: number;
}

export type BlockLayout = DomainLayout | FoldedDomainsLayout;

export const FOLDED_DOMAINS_ID = "#more-domains";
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

type DomainEntry = { domain: DomainCompositionRow } | { folded: DomainCompositionRow[] };
type CellEntry = { cell: CompositionCell } | { folded: CompositionCell[] };

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const domainWeight = (domain: DomainCompositionRow) => Math.max(1, domain.total);

/**
 * The project's map in miniature: domains as blocks whose area is their concept count, each holding
 * its capabilities as cells laid the same way, every cell deciding how it can show its name and its
 * elements. Whatever would fall under the legibility floor folds into one "+N" block or cell valued
 * at what it holds. O(n log² n) in cells when the fold search is monotone (see `fitTreemap`), plus
 * one `measure` call per name word.
 */
export function layoutComposition(
  domains: readonly DomainCompositionRow[],
  area: { width: number; height: number },
  measure: MeasureText,
  looseTitle: string,
  metrics: CompositionMetrics = compositionMetrics(),
): BlockLayout[] {
  const bounds: Box = { x: 0, y: 0, width: area.width, height: area.height };
  const blocks = fitTreemap<DomainEntry>(
    domains.map((domain) => ({ value: domainWeight(domain), key: `${domain.title}\u0000${domain.id}`, data: { domain } })),
    bounds,
    {
      floor: metrics.blockFloor,
      gapPx: metrics.domainGap,
      fold: (hidden) => ({ value: sum(hidden.map((item) => item.value)), key: FOLDED_DOMAINS_ID, data: { folded: hidden.flatMap(domainsOf) } }),
    },
  );
  return blocks.rects.map(({ item, box }): BlockLayout => {
    if ("folded" in item.data) {
      return { kind: "folded-domains", id: FOLDED_DOMAINS_ID, box, domains: item.data.folded, concepts: item.value };
    }
    const { domain } = item.data;
    const inner: Box = {
      x: box.x + metrics.domainInset,
      y: box.y + metrics.domainHeader,
      width: Math.max(0, box.width - metrics.domainInset * 2),
      height: Math.max(0, box.height - metrics.domainHeader - metrics.domainInset),
    };
    const foldId = foldedCellsId(domain.id);
    const cells = fitTreemap<CellEntry>(
      compositionCells(domain, looseTitle).map((cell) => ({ value: cell.weight, key: `${cell.title}\u0000${cell.id}`, data: { cell } })),
      inner,
      {
        floor: metrics.cellFloor,
        gapPx: metrics.cellGap,
        fold: (hidden) => ({ value: sum(hidden.map((cellItem) => cellItem.value)), key: foldId, data: { folded: hidden.flatMap(cellsOf) } }),
      },
    );
    return {
      kind: "domain",
      domain,
      value: domain.total,
      box,
      cells: cells.rects.map(({ item: cellItem, box: cellBox }): CellSlot =>
        "folded" in cellItem.data
          ? { kind: "folded", id: foldId, box: cellBox, cells: cellItem.data.folded, concepts: cellItem.value }
          : layoutCell(cellItem.data.cell, cellBox, measure, metrics),
      ),
    };
  });
}

function domainsOf(item: TreemapItem<DomainEntry>): DomainCompositionRow[] {
  return "folded" in item.data ? item.data.folded : [item.data.domain];
}

function cellsOf(item: TreemapItem<CellEntry>): CompositionCell[] {
  return "folded" in item.data ? item.data.folded : [item.data.cell];
}

/** The drawn slot a selection lives in: the cell itself, or the fold that holds it. O(cells). */
export function slotOf(layout: readonly BlockLayout[], cellId: string): { slotId: string; domainId: string | null } | null {
  for (const block of layout) {
    if (block.kind === "folded-domains") {
      if (block.id === cellId || block.domains.some((domain) => domain.id === cellId || cellIdsOf(domain).includes(cellId))) {
        return { slotId: block.id, domainId: null };
      }
      continue;
    }
    for (const slot of block.cells) {
      const id = slot.kind === "cell" ? slot.cell.id : slot.id;
      if (id === cellId || (slot.kind === "folded" && slot.cells.some((cell) => cell.id === cellId))) return { slotId: id, domainId: block.domain.id };
    }
  }
  return null;
}

function cellIdsOf(domain: DomainCompositionRow): string[] {
  return [...domain.capabilities.map((capability) => capability.id), ...(domain.looseElements.length > 0 ? [`${domain.id}#loose`] : [])];
}

/** How one cell of the given box shows its name and elements. O(words in the name). */
export function layoutCell(cell: CompositionCell, box: Box, measure: MeasureText, metrics: CompositionMetrics = compositionMetrics()): CellLayout {
  const size: CellTextSize = box.width < metrics.smallWidth || box.height < metrics.smallHeight ? "label" : "body";
  const leading = metrics.leading[size];
  const stacked = box.width < metrics.stackedWidth && cell.capabilityId !== null;
  const glyphColumn = stacked || cell.capabilityId === null ? 0 : metrics.glyphColumn[size];
  const textWidth = Math.max(1, box.width - metrics.cellPadX * 2 - glyphColumn);
  const nameHeightAvailable = box.height - metrics.cellPadY * 2 - (stacked ? metrics.stackedGlyph : 0);

  const words = cell.title.split(/\s+/).filter(Boolean);
  const nowrap = Math.max(0, ...words.map((word) => measure(word, size))) > textWidth;
  const wrappedLines = nowrap ? 1 : wrapLineCount(words, textWidth, size, measure);
  const naturalLines = Math.min(MAX_TITLE_LINES, wrappedLines);
  const base = { kind: "cell" as const, cell, box, size, stacked, nowrap };
  const truncatedAt = (lines: number) => nowrap || wrappedLines > lines;

  const count = cell.elements.length;
  const namesHeight = metrics.elementsTop + metrics.nameRow * count;
  const fitsNames = count > 0 && box.width >= metrics.namesMinWidth && nameHeightAvailable - naturalLines * leading >= namesHeight;
  if (fitsNames) {
    return { ...base, titleLines: naturalLines, truncated: truncatedAt(naturalLines), elements: "names", elementsShown: count, moreCount: 0 };
  }
  if (count === 0) {
    const lines = clampLines(Math.floor(nameHeightAvailable / leading), naturalLines);
    return { ...base, titleLines: lines, truncated: truncatedAt(lines), elements: "none", elementsShown: 0, moreCount: 0 };
  }

  // Marks: the name keeps as many lines as leave room for at least one row of marks.
  const markStep = metrics.mark + metrics.markGap;
  const perRow = Math.max(1, Math.floor((box.width - metrics.cellPadX * 2 + metrics.markGap) / markStep));
  const linesWithMarks = clampLines(Math.floor((nameHeightAvailable - metrics.elementsTop - metrics.mark) / leading), naturalLines);
  const rows = Math.max(0, Math.floor((nameHeightAvailable - linesWithMarks * leading - metrics.elementsTop + metrics.markGap) / markStep));
  const slots = perRow * rows;
  const truncated = truncatedAt(linesWithMarks);
  if (slots >= count) {
    return { ...base, titleLines: linesWithMarks, truncated, elements: "marks", elementsShown: count, moreCount: 0 };
  }
  // The last row gives up the marks the `+k` label needs.
  const shown = Math.max(0, slots - Math.ceil(metrics.moreLabel / markStep));
  return { ...base, titleLines: linesWithMarks, truncated, elements: rows > 0 ? "marks" : "none", elementsShown: shown, moreCount: count - shown };
}

/** Lines a greedy word wrap fills at `width`, words kept whole as the cell's `keep-all` keeps them. */
function wrapLineCount(words: readonly string[], width: number, size: CellTextSize, measure: MeasureText): number {
  const space = measure(" ", size);
  let lines = 1;
  let lineWidth = 0;
  for (const word of words) {
    const wordWidth = measure(word, size);
    if (lineWidth === 0) lineWidth = wordWidth;
    else if (lineWidth + space + wordWidth <= width) lineWidth += space + wordWidth;
    else {
      lines += 1;
      lineWidth = wordWidth;
    }
  }
  return lines;
}

function clampLines(available: number, natural: number): number {
  return Math.max(1, Math.min(available, natural, MAX_TITLE_LINES));
}
