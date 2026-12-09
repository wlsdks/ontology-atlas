import { binaryTreemap, insetForGap, type Box } from "@/shared/lib/treemap/binary-treemap";
import type { DomainCompositionRow, DomainElement } from "./domain-composition";

/** Pixel geometry of the composition map; each mirrors a token the cells are drawn with. */
const DOMAIN_GAP_PX = 6;
const DOMAIN_HEADER_PX = 32;
const DOMAIN_INSET_PX = 6;
const CELL_GAP_PX = 4;
/** Cell padding 7px 8px plus its 1px border, per side. */
const CELL_PAD_Y_PX = 8;
const CELL_PAD_X_PX = 9;
const GLYPH_COLUMN_PX = { body: 18, label: 17 } as const;
/** `--leading-body` and `--leading-label`. */
const LEADING_PX = { body: 20, label: 16 } as const;
const STACKED_GLYPH_PX = 15;
const ELEMENTS_TOP_PX = 6;
const NAME_ROW_PX = 18;
const MARK_PX = 9;
const MARK_GAP_PX = 3;
const MORE_LABEL_PX = 22;
const MAX_TITLE_LINES = 3;

/** Below either, the cell's name drops to `text-label`. */
const SMALL_WIDTH_PX = 120;
const SMALL_HEIGHT_PX = 64;
/** Below this the glyph sits above the name. */
const STACKED_WIDTH_PX = 84;
/** Element names need this width; narrower cells draw one mark per element. */
const NAMES_MIN_WIDTH_PX = 118;

export type CellTextSize = keyof typeof LEADING_PX;
/** Width in pixels of `text` set in the cell's name type at `size`; the UI measures with a canvas. */
export type MeasureText = (text: string, size: CellTextSize) => number;

export interface CompositionCell {
  /** The capability's id, or `<domain id>#loose` for the elements a domain holds outside any capability. */
  id: string;
  capabilityId: string | null;
  title: string;
  docSlug: string | null;
  elementCount: number;
  elements: readonly DomainElement[];
}

export interface CellLayout {
  cell: CompositionCell;
  box: Box;
  size: CellTextSize;
  /** The glyph sits above the name. */
  stacked: boolean;
  /** Lines the name may wrap to; 1 with `nowrap` ellipsizes a name whose longest word does not fit. */
  titleLines: number;
  nowrap: boolean;
  elements: "names" | "marks" | "none";
  /** How many elements the cell draws; the rest is `moreCount`. */
  elementsShown: number;
  moreCount: number;
}

export interface DomainLayout {
  domain: DomainCompositionRow;
  /** Σ(1 + elements) over its capabilities, plus the elements it holds directly. */
  value: number;
  box: Box;
  cells: CellLayout[];
}

/** One cell per capability, plus one for the elements a domain holds outside any capability. */
export function compositionCells(domain: DomainCompositionRow, looseTitle: string): CompositionCell[] {
  const cells: CompositionCell[] = domain.capabilities.map((capability) => ({
    id: capability.id,
    capabilityId: capability.id,
    title: capability.title,
    docSlug: capability.docSlug,
    elementCount: capability.elementCount,
    elements: capability.elements,
  }));
  if (domain.looseElements.length > 0) {
    cells.push({
      id: `${domain.id}#loose`,
      capabilityId: null,
      title: looseTitle,
      docSlug: null,
      elementCount: domain.looseElements.length,
      elements: domain.looseElements,
    });
  }
  return cells;
}

const cellValue = (cell: CompositionCell) => (cell.capabilityId === null ? cell.elementCount : 1 + cell.elementCount);

/**
 * The project's map in miniature: domains as blocks whose area is their concept count, each holding
 * its capabilities as cells laid the same way, every cell deciding how it can show its name and its
 * elements. O(n log n) in cells (two binary-partition passes) plus one `measure` call per name word.
 */
export function layoutComposition(
  domains: readonly DomainCompositionRow[],
  area: { width: number; height: number },
  measure: MeasureText,
  looseTitle: string,
): DomainLayout[] {
  const bounds: Box = { x: 0, y: 0, width: area.width, height: area.height };
  const entries = domains.map((domain) => {
    const cells = compositionCells(domain, looseTitle);
    return { domain, cells, value: Math.max(1, cells.reduce((sum, cell) => sum + cellValue(cell), 0)) };
  });
  const blocks = binaryTreemap(
    entries.map((entry) => ({ value: entry.value, key: `${entry.domain.title}\u0000${entry.domain.id}`, data: entry })),
    bounds,
  );
  return blocks.map((block) => {
    const box = insetForGap(block, bounds, DOMAIN_GAP_PX);
    const inner: Box = {
      x: box.x + DOMAIN_INSET_PX,
      y: box.y + DOMAIN_HEADER_PX,
      width: Math.max(0, box.width - DOMAIN_INSET_PX * 2),
      height: Math.max(0, box.height - DOMAIN_HEADER_PX - DOMAIN_INSET_PX),
    };
    const cells = binaryTreemap(
      block.item.data.cells.map((cell) => ({ value: cellValue(cell), key: `${cell.title}\u0000${cell.id}`, data: cell })),
      inner,
    ).map((rect) => layoutCell(rect.item.data, insetForGap(rect, inner, CELL_GAP_PX), measure));
    return { domain: block.item.data.domain, value: block.item.data.value, box, cells };
  });
}

/** How one cell of the given box shows its name and elements. O(words in the name). */
export function layoutCell(cell: CompositionCell, box: Box, measure: MeasureText): CellLayout {
  const size: CellTextSize = box.width < SMALL_WIDTH_PX || box.height < SMALL_HEIGHT_PX ? "label" : "body";
  const leading = LEADING_PX[size];
  const stacked = box.width < STACKED_WIDTH_PX && cell.capabilityId !== null;
  const glyphColumn = stacked || cell.capabilityId === null ? 0 : GLYPH_COLUMN_PX[size];
  const textWidth = Math.max(1, box.width - CELL_PAD_X_PX * 2 - glyphColumn);
  const nameHeightAvailable = box.height - CELL_PAD_Y_PX * 2 - (stacked ? STACKED_GLYPH_PX : 0);

  const longestWord = Math.max(0, ...cell.title.split(/\s+/).filter(Boolean).map((word) => measure(word, size)));
  const nowrap = longestWord > textWidth;
  const naturalLines = nowrap ? 1 : Math.min(MAX_TITLE_LINES, Math.max(1, Math.ceil(measure(cell.title, size) / textWidth)));

  const count = cell.elements.length;
  const namesHeight = ELEMENTS_TOP_PX + NAME_ROW_PX * count;
  const fitsNames = count > 0 && box.width >= NAMES_MIN_WIDTH_PX && nameHeightAvailable - naturalLines * leading >= namesHeight;
  if (fitsNames) {
    return { cell, box, size, stacked, titleLines: naturalLines, nowrap, elements: "names", elementsShown: count, moreCount: 0 };
  }
  if (count === 0) {
    const lines = clampLines(Math.floor(nameHeightAvailable / leading), naturalLines);
    return { cell, box, size, stacked, titleLines: lines, nowrap, elements: "none", elementsShown: 0, moreCount: 0 };
  }

  // Marks: the name keeps as many lines as leave room for at least one row of marks.
  const markStep = MARK_PX + MARK_GAP_PX;
  const perRow = Math.max(1, Math.floor((box.width - CELL_PAD_X_PX * 2 + MARK_GAP_PX) / markStep));
  const linesWithMarks = clampLines(Math.floor((nameHeightAvailable - ELEMENTS_TOP_PX - MARK_PX) / leading), naturalLines);
  const rows = Math.max(0, Math.floor((nameHeightAvailable - linesWithMarks * leading - ELEMENTS_TOP_PX + MARK_GAP_PX) / markStep));
  const slots = perRow * rows;
  if (slots >= count) {
    return { cell, box, size, stacked, titleLines: linesWithMarks, nowrap, elements: "marks", elementsShown: count, moreCount: 0 };
  }
  // The last row gives up the marks the `+k` label needs.
  const shown = Math.max(0, slots - Math.ceil(MORE_LABEL_PX / markStep));
  return { cell, box, size, stacked, titleLines: linesWithMarks, nowrap, elements: rows > 0 ? "marks" : "none", elementsShown: shown, moreCount: count - shown };
}

function clampLines(available: number, natural: number): number {
  return Math.max(1, Math.min(available, natural, MAX_TITLE_LINES));
}
