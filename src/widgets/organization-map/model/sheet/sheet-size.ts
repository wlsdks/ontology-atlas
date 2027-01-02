import { divisionShape, withoutUnitsUnder, type SheetPacking, type UnitSheet } from './unit-sheet';

export type SheetStepKey = 'large' | 'normal' | 'close' | 'narrow';

/** One size of the sheet. Every length is a pixel at a root of 16 px; `fitSheet` answers it at the reader's own text size. */
export interface SheetStep {
  key: SheetStepKey;
  /** The least and the greatest height of a line. */
  pitch: readonly [number, number];
  nameSize: number;
  titleSize: number;
  /** Round the sheet, and between it and what stands at its right. */
  margin: number;
  /** The line that names the whole organization. */
  head: number;
  /** A division's title, the least; a window with room to spare gives every title up to `TITLE_SPARE` more. */
  title: number;
  foot: number;
  /** From a division's edge to its columns. */
  pad: number;
  gapAcross: number;
  gapDown: number;
  nameInset: number;
  /** The radius of the sign after a name. */
  sign: number;
}

const COMMON = { margin: 12, head: 44, foot: 8, pad: 6, gapAcross: 8, gapDown: 8, nameInset: 8, sign: 6 } as const;

/** Largest first: the sheet takes the first in which every unit has its line. */
const STEPS: readonly SheetStep[] = [
  { ...COMMON, key: 'large', pitch: [30, 40], nameSize: 14.5, titleSize: 16, head: 48, title: 44 },
  { ...COMMON, key: 'normal', pitch: [22, 32], nameSize: 13, titleSize: 16, title: 36 },
  { ...COMMON, key: 'close', pitch: [20, 28], nameSize: 11.5, titleSize: 14.5, title: 32, sign: 5 },
  { key: 'narrow', pitch: [16, 20], nameSize: 11, titleSize: 13, margin: 6, head: 36, title: 26, foot: 4, pad: 4, gapAcross: 4, gapDown: 6, nameInset: 4, sign: 4.5 },
];
const TITLE_SPARE = 16;
const SIGN_GAP = 4;
/** What stands at the sheet's right: the lists, and what is pressed. */
export const SHEET_PLACE_WIDTH = 320;
/** A column fits all names but the longest in a hundred, and is never wider than this many letters for them. */
const NAMES_THAT_FIT = 0.99;
const LETTERS_AT_MOST = 16;
/** The least type keeps the lists beside the sheet only where the units still have this much. */
const LEAST_TYPE_BESIDE_LISTS = 1000;
/** So a sign, its margin within its own box and all, is as wide as it is drawn beside a name. */
const SIGN_MARGIN = 1;

/** What a sheet of one step costs: a line too many a thousand, a pixel left under it one for each column, an empty cell its height. */
const OVER_COST = 1000;

export type NameWeight = 'department' | 'team';

export interface SheetNames {
  widthOf: (slug: string, weight: NameWeight, sizePx: number) => number;
  /** How many signs stand after the name. */
  signsOf: (slug: string) => number;
}

export interface FittedSheet {
  /** At the reader's text size. */
  step: SheetStep;
  packing: SheetPacking;
  linePx: number;
  titlePx: number;
  /** The lists stand beside the sheet at all times. */
  listsStand: boolean;
  /** What the units may take. */
  areaWidth: number;
  /** The height of every line and title together; more than the frame's when nothing fits. */
  contentHeight: number;
}

const scaled = (step: SheetStep, scale: number): SheetStep => ({
  key: step.key,
  pitch: [Math.ceil(step.pitch[0] * scale), Math.floor(step.pitch[1] * scale)],
  nameSize: step.nameSize * scale,
  titleSize: step.titleSize * scale,
  margin: step.margin * scale,
  head: step.head * scale,
  title: step.title * scale,
  foot: step.foot * scale,
  pad: step.pad * scale,
  gapAcross: step.gapAcross * scale,
  gapDown: step.gapDown * scale,
  nameInset: step.nameInset * scale,
  sign: step.sign * scale,
});

/** Between two columns, whether of one division or of two, so every column stands on one grid. */
export const gutterOf = (step: SheetStep) => 2 * step.pad + step.gapAcross;
export const signSize = (step: SheetStep) => 2 * (step.sign + SIGN_MARGIN);
export const signWidth = (step: SheetStep) => signSize(step) + SIGN_GAP;
export const signGap = SIGN_GAP;

/** How tall a stack of divisions is, each of so many lines. */
const stackHeight = (lines: readonly number[], step: SheetStep, linePx: number, titlePx: number) =>
  lines.reduce((sum, each) => sum + each * linePx + titlePx + step.foot, 0) + step.gapDown * (lines.length - 1);

export function rowHeight(row: SheetPacking['rows'][number], divisionLines: readonly number[], step: SheetStep, linePx: number, titlePx: number): number {
  return Math.max(...row.map((stack) => stackHeight(stack.map((at) => divisionLines[at]), step, linePx, titlePx)));
}

/** How tall the row of units that are part of none yet is, with the gap over it. */
const looseHeight = (sheet: UnitSheet, columns: number, step: SheetStep, linePx: number, titlePx: number) =>
  sheet.loose.length === 0 ? 0 : step.gapDown + titlePx + Math.ceil(sheet.loose.length / columns) * linePx + step.foot;

/** The narrowest column in which all names but the longest in a hundred stand whole, their signs after them. */
function leastColumn(sheet: UnitSheet, names: SheetNames, step: SheetStep): number {
  const widths: number[] = [];
  // A department's own ground ends after its name; a team's name runs up to the next column's.
  const add = (slug: string, weight: NameWeight) => widths.push(names.widthOf(slug, weight, step.nameSize) + names.signsOf(slug) * signWidth(step) + step.nameInset + (weight === 'department' ? step.nameInset : 1 - step.pad));
  for (const division of sheet.divisions) {
    for (const department of division.departments) {
      if (department.id !== null) add(department.id, 'department');
      for (const team of department.teams) add(team.id, 'team');
    }
  }
  for (const slug of sheet.loose) add(slug, 'team');
  widths.sort((a, b) => a - b);
  const longest = widths[Math.floor(NAMES_THAT_FIT * (widths.length - 1))] ?? 0;
  return Math.min(longest, step.nameSize * LETTERS_AT_MOST);
}

interface Packed {
  packing: SheetPacking;
  linePx: number;
  titlePx: number;
  contentHeight: number;
  cost: number;
}

/**
 * How well `packing` stands, judged without the units that stand under a division's departments unless they make it
 * too tall: one more of them then moves no division. O(units).
 */
function packed(sheet: UnitSheet, packing: SheetPacking, step: SheetStep, height: number): Packed {
  const all = stood(sheet, packing, step, height);
  const divisionLines = packing.divisionLines.map((lines, at) => withoutUnitsUnder(sheet.divisions[at], lines));
  if (all.contentHeight > height || divisionLines.every((lines, at) => lines === packing.divisionLines[at])) return all;
  return { ...all, cost: stood(sheet, { ...packing, divisionLines }, step, height).cost };
}

/** The tallest whole line in which `packing` stays within `height`; what is left goes to the titles alike. */
function stood(sheet: UnitSheet, packing: SheetPacking, step: SheetStep, height: number): Packed {
  const shapes = packing.divisionLines.map((lines, at) => divisionShape(sheet.divisions[at], lines));
  const lines = shapes.map((shape) => shape.lines);
  const tall = (linePx: number, titlePx: number) =>
    packing.rows.reduce((sum, row) => sum + rowHeight(row, lines, step, linePx, titlePx), 0) + step.gapDown * (packing.rows.length - 1) + looseHeight(sheet, packing.columns, step, linePx, titlePx);
  let linePx = step.pitch[1];
  while (linePx > step.pitch[0] && tall(linePx, step.title) > height) linePx -= 1;
  let titlePx = step.title;
  while (titlePx + 1 <= step.title + TITLE_SPARE && tall(linePx, titlePx + 1) <= height) titlePx += 1;
  const contentHeight = tall(linePx, titlePx);
  let empty = shapes.reduce((sum, shape) => sum + shape.emptyCells, 0);
  for (const row of packing.rows) {
    const stackLines = row.map((stack) => stack.reduce((sum, at) => sum + lines[at] + 2, 0));
    const most = Math.max(...stackLines);
    row.forEach((stack, at) => { empty += (most - stackLines[at]) * shapes[stack[0]].columns; });
  }
  const over = Math.max(0, contentHeight - height);
  return { packing, linePx, titlePx, contentHeight, cost: over * OVER_COST + Math.max(0, height - contentHeight) * packing.columns + empty * linePx };
}

/**
 * The largest type in which every unit has its line in `frame`, with the lists beside the sheet where
 * that leaves names readable, and the number of columns that wastes the least ground. Where nothing
 * fits, the least type: the sheet is then taller than the frame. O(steps · packings · units).
 */
export function fitSheet(sheet: UnitSheet, names: SheetNames, frame: { width: number; height: number }, scale: number): FittedSheet | null {
  let last: FittedSheet | null = null;
  const tries = [...STEPS.map((step) => ({ step, listsStand: true })), ...STEPS.map((step) => ({ step, listsStand: false }))];
  for (const { step: unscaled, listsStand } of tries) {
    const step = scaled(unscaled, scale);
    // Neither an organization without one top unit nor the lists' own presses need a line over it.
    if (sheet.above.length === 0 && listsStand) step.head = step.margin;
    const areaWidth = frame.width - (listsStand ? 3 * step.margin + SHEET_PLACE_WIDTH * scale : 2 * step.margin);
    if (listsStand && step.key === 'narrow' && areaWidth < LEAST_TYPE_BESIDE_LISTS * scale) continue;
    const height = frame.height - step.head - step.margin;
    const gutter = gutterOf(step);
    const most = Math.max(1, Math.floor((areaWidth - 2 * step.pad + gutter) / (leastColumn(sheet, names, step) + gutter)));
    let best: Packed | null = null;
    for (const packing of sheet.packings) {
      if (packing.columns > most && best) continue;
      const each = packed(sheet, packing, step, height);
      if (!best || each.cost < best.cost) best = each;
    }
    if (!best) return null;
    last = { step, packing: best.packing, linePx: best.linePx, titlePx: best.titlePx, listsStand, areaWidth, contentHeight: best.contentHeight };
    if (best.contentHeight <= height && best.packing.columns <= most) return last;
  }
  return last;
}
