import { gutterOf, rowHeight, type FittedSheet } from './sheet-size';
import { divisionShape, LINE_BREAK, type UnitSheet } from './unit-sheet';

export interface PlacedUnit {
  slug: string;
  kind: 'division' | 'department' | 'team';
  /** The left edge of its ground, and the middle of its line. */
  x: number;
  y: number;
  width: number;
  /** How many units stand between a team and its department. */
  depth: number;
  /** Its row of divisions, and the first column it stands in. */
  row: number;
  column: number;
  /** The division it is in, or is. */
  division: string;
}

export interface PlacedDivision {
  slug: string;
  left: number;
  top: number;
  width: number;
  height: number;
  column: number;
  columns: number;
}

export interface SheetRow {
  top: number;
  height: number;
  /** The middle of every gutter, and of the margin at either end. */
  lanes: number[];
}

export interface SheetPlaces {
  units: ReadonlyMap<string, PlacedUnit>;
  divisions: readonly PlacedDivision[];
  rows: readonly SheetRow[];
  columns: number;
  /** From one column to the next. */
  columnStep: number;
  height: number;
}

/** The block of the units that are part of none yet, which is no unit itself. */
export const LOOSE = '';

/** A row of few columns may widen them this much to reach the sheet's right edge. */
const WIDEN_AT_MOST = 1.5;

/** Where every unit stands, from the top left of the sheet's frame. O(units). */
export function placeSheet(sheet: UnitSheet, fitted: FittedSheet): SheetPlaces {
  const { step, packing, linePx, titlePx, areaWidth, listsStand } = fitted;
  const gutter = gutterOf(step);
  const left = step.margin + step.pad;
  const widthOfColumns = (columns: number) => (areaWidth - 2 * step.pad - gutter * (columns - 1)) / columns;
  const leastWidth = widthOfColumns(packing.columns);
  const shapes = packing.divisionLines.map((lines, at) => divisionShape(sheet.divisions[at], lines));
  const divisionLines = shapes.map((shape) => shape.lines);
  const units = new Map<string, PlacedUnit>();
  const divisions: PlacedDivision[] = [];
  const rows: SheetRow[] = [];
  let top = step.head;
  packing.rows.forEach((stacks, row) => {
    const columns = stacks.reduce((sum, stack) => sum + shapes[stack[0]].columns, 0);
    // A sheet that slides by whole columns keeps them all alike.
    const width = listsStand ? Math.min(widthOfColumns(columns), leastWidth * WIDEN_AT_MOST) : leastWidth;
    const columnStep = width + gutter;
    const height = rowHeight(stacks, divisionLines, step, linePx, titlePx);
    let column = 0;
    for (const stack of stacks) {
      let divisionTop = top;
      stack.forEach((at, place) => {
        const division = sheet.divisions[at];
        const shape = shapes[at];
        const isLast = place === stack.length - 1;
        const tall = isLast ? top + height - divisionTop : shape.lines * linePx + titlePx + step.foot;
        const x = left + column * columnStep;
        const spanned = (span: number) => span * width + (span - 1) * gutter;
        divisions.push({ slug: division.id, left: x - step.pad, top: divisionTop, width: spanned(shape.columns) + 2 * step.pad, height: tall, column, columns: shape.columns });
        const common = { row, division: division.id };
        units.set(division.id, { ...common, slug: division.id, kind: 'division', x, y: divisionTop + titlePx / 2 + 1, width, depth: 0, column });
        let lineTop = divisionTop + titlePx;
        let next = 0;
        for (const line of packing.divisionLines[at]) {
          let across = 0;
          for (const department of division.departments.slice(next, next + line.departments)) {
            const from = column + across;
            const named = department.id === null ? 0 : 1;
            if (department.id !== null) units.set(department.id, { ...common, slug: department.id, kind: 'department', x: left + from * columnStep, y: lineTop + linePx / 2, width: spanned(department.span), depth: 0, column: from });
            const inOneColumn = Math.ceil(department.teams.length / department.span);
            department.teams.forEach((team, index) => {
              const over = Math.floor(index / inOneColumn);
              units.set(team.id, { ...common, slug: team.id, kind: 'team', x: left + (from + over) * columnStep, y: lineTop + linePx * ((index % inOneColumn) + named + 0.5), width, depth: team.depth, column: from + over });
            });
            across += department.span;
          }
          next += line.departments;
          lineTop += linePx * (line.lines + LINE_BREAK);
        }
        divisionTop += tall + step.gapDown;
      });
      column += shapes[stack[0]].columns;
    }
    rows.push({ top, height, lanes: Array.from({ length: columns + 1 }, (_, lane) => left + lane * columnStep - gutter / 2) });
    top += height + step.gapDown;
  });
  if (sheet.loose.length > 0) {
    const columnStep = leastWidth + gutter;
    const height = titlePx + Math.ceil(sheet.loose.length / packing.columns) * linePx + step.foot;
    divisions.push({ slug: LOOSE, left: left - step.pad, top, width: areaWidth, height, column: 0, columns: packing.columns });
    sheet.loose.forEach((slug, at) => {
      const column = at % packing.columns;
      units.set(slug, { slug, kind: 'team', x: left + column * columnStep, y: top + titlePx + linePx * (Math.floor(at / packing.columns) + 0.5), width: leastWidth, depth: 0, row: rows.length, column, division: LOOSE });
    });
    rows.push({ top, height, lanes: Array.from({ length: packing.columns + 1 }, (_, lane) => left + lane * columnStep - gutter / 2) });
    top += height + step.gapDown;
  }
  return { units, divisions, rows, columns: packing.columns, columnStep: leastWidth + gutter, height: top - step.gapDown + step.margin };
}

/** The order a person reads the sheet in: by rows of divisions, then columns, then lines. */
export function readingOrder(places: SheetPlaces): (slug: string) => number {
  const order = new Map(
    [...places.units.values()]
      .sort((a, b) => a.row - b.row || a.column - b.column || a.y - b.y)
      .map((unit, at) => [unit.slug, at]),
  );
  return (slug) => order.get(slug) ?? order.size;
}
