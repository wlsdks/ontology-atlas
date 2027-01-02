/** An organization's units as one sheet, as `organization_map` answers it for a folder too large for the map. */

/** `depth`: how many units stand between it and its department. */
export interface SheetTeam {
  id: string;
  depth: number;
}

/** `id` is `null` for the units of a division that have no units of their own; `span` counts columns. */
export interface SheetDepartment {
  id: string | null;
  span: number;
  teams: readonly SheetTeam[];
}

export interface SheetDivision {
  id: string;
  departments: readonly SheetDepartment[];
}

/** How many of a division's departments stand beside each other, and how many lines they take. */
export interface SheetLine {
  departments: number;
  lines: number;
}

export interface SheetPacking {
  columns: number;
  /** For each division, by its place in `UnitSheet.divisions`. */
  divisionLines: readonly (readonly SheetLine[])[];
  /** Rows of divisions, each of stacks, each of divisions of one width. */
  rows: readonly (readonly (readonly number[])[])[];
}

export interface UnitSheet {
  /** The units over the divisions, the top one first. */
  above: readonly string[];
  divisions: readonly SheetDivision[];
  /** Units that are part of none and hold none: they stand in a row of their own under the divisions. */
  loose: readonly string[];
  packings: readonly SheetPacking[];
}

/** Half a line stands between two lines of departments. */
export const LINE_BREAK = 0.5;

/** The lines of a division but the last ones, which hold its units without teams under its departments. */
export function withoutUnitsUnder(division: SheetDivision, lines: readonly SheetLine[]): readonly SheetLine[] {
  let from = 0;
  const under = lines.findIndex((line, at) => {
    const first = division.departments[from];
    from += line.departments;
    return at > 0 && first.id !== null && first.teams.length === 0;
  });
  return under < 0 ? lines : lines.slice(0, under);
}

/** A division's departments in columns and lines. */
export function divisionShape(division: SheetDivision, lines: readonly SheetLine[]): { columns: number; lines: number; emptyCells: number } {
  let from = 0;
  const spans = lines.map((line) => {
    const departments = division.departments.slice(from, from + line.departments);
    from += line.departments;
    const columns = departments.reduce((sum, department) => sum + department.span, 0);
    const filled = departments.reduce((sum, department) => sum + department.teams.length + (department.id === null ? 0 : department.span), 0);
    return { columns, lines: line.lines, filled };
  });
  const columns = Math.max(1, ...spans.map((line) => line.columns));
  return {
    columns,
    lines: spans.reduce((sum, line) => sum + line.lines, 0) + LINE_BREAK * Math.max(0, lines.length - 1),
    emptyCells: spans.reduce((sum, line) => sum + columns * line.lines - line.filled, 0),
  };
}
