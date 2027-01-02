import type { SheetPlaces } from './sheet-places';

interface Point {
  x: number;
  y: number;
}

/** So two lines along one lane never cover each other, the one that warns stands this far beside. */
const BESIDE_PX = { wide: 3, narrow: 2 } as const;
const SAME_PX = 0.1;

const middleBetween = (places: SheetPlaces, gapDown: number) => ({
  under: (row: number) => places.rows[row].top + places.rows[row].height + gapDown / 2,
  over: (row: number) => places.rows[row].top - gapDown / 2,
});

/**
 * The turns of a line from one unit to another: out at its left edge, down the gutters and across the
 * gaps between rows of divisions, in at the other's left edge. A gutter holds no name, so a line
 * crosses none. `columnsOn` says how many columns a division's title has moved on to stay in view.
 * `null` where one of the two is not on the sheet. O(rows · lanes).
 */
export function sheetLine(places: SheetPlaces, step: { pad: number; gapAcross: number; gapDown: number }, from: string, to: string, isBeside: boolean, isNarrow: boolean, columnsOn: (slug: string) => number = () => 0): Point[] | null {
  const shown = (slug: string) => {
    const unit = places.units.get(slug);
    const on = columnsOn(slug);
    return unit && on > 0 ? { ...unit, x: unit.x + on * places.columnStep, column: unit.column + on } : unit;
  };
  const [start, end] = [shown(from), shown(to)];
  if (!start || !end || from === to) return null;
  const halfGutter = step.pad + step.gapAcross / 2;
  const [leaves, arrives] = [start.x - halfGutter, end.x - halfGutter];
  const gap = middleBetween(places, step.gapDown);
  const turns: Point[] = [{ x: start.x, y: start.y }, { x: leaves, y: start.y }];
  if (start.row === end.row && start.column !== end.column) {
    const [over, under] = [gap.over(start.row), gap.under(start.row)];
    const isLastRow = start.row === places.rows.length - 1;
    const y = isLastRow || start.y + end.y - 2 * over <= 2 * under - start.y - end.y ? over : under;
    turns.push({ x: leaves, y }, { x: arrives, y });
  } else if (start.row !== end.row) {
    const down = end.row > start.row ? 1 : -1;
    let x = leaves;
    for (let row = start.row; row !== end.row; row += down) {
      const y = down > 0 ? gap.under(row) : gap.over(row);
      const lanes = places.rows[row + down].lanes;
      const next = row + down === end.row ? arrives : lanes.reduce((best, lane) => (Math.abs(lane - x) < Math.abs(best - x) ? lane : best));
      turns.push({ x, y }, { x: next, y });
      x = next;
    }
  }
  turns.push({ x: arrives, y: end.y }, { x: end.x, y: end.y });
  if (isBeside) {
    const aside = isNarrow ? BESIDE_PX.narrow : BESIDE_PX.wide;
    turns.forEach((turn, at) => {
      if (at > 0 && at < turns.length - 1) turn.x += aside;
      if (at < turns.length - 2) turn.y += aside;
    });
  }
  return withoutStraights(turns);
}

function withoutStraights(turns: readonly Point[]): Point[] {
  const moved = turns.filter((turn, at) => at === 0 || Math.hypot(turn.x - turns[at - 1].x, turn.y - turns[at - 1].y) > SAME_PX);
  return moved.filter((turn, at) => {
    const [before, after] = [moved[at - 1], moved[at + 1]];
    if (!before || !after) return true;
    const isOnOneLine = (axis: 'x' | 'y') => Math.abs(before[axis] - turn[axis]) < SAME_PX && Math.abs(after[axis] - turn[axis]) < SAME_PX;
    return !isOnOneLine('x') && !isOnOneLine('y');
  });
}

/** An SVG path through the turns, each rounded by at most `radius`. */
export function roundedPath(turns: readonly Point[], radius: number): string {
  const [first, ...rest] = turns;
  if (!first) return '';
  let path = `M${first.x} ${first.y}`;
  rest.forEach((turn, at) => {
    const before = turns[at];
    const after = rest[at + 1];
    if (!after) {
      path += `L${turn.x} ${turn.y}`;
      return;
    }
    const [inLength, outLength] = [Math.hypot(turn.x - before.x, turn.y - before.y), Math.hypot(after.x - turn.x, after.y - turn.y)];
    const r = Math.min(radius, inLength / 2, outLength / 2);
    const toward = (point: Point, length: number) => `${turn.x + ((point.x - turn.x) * r) / length} ${turn.y + ((point.y - turn.y) * r) / length}`;
    path += `L${toward(before, inLength)}Q${turn.x} ${turn.y} ${toward(after, outLength)}`;
  });
  return path;
}
