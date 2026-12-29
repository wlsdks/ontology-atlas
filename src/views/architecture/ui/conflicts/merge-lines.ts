import { isBranch, rowKey, type MapRow } from './branch-rows';

/** Two rows joined at one place: two branches that conflict, or two that changed the same files. */
export interface Joint {
  id: string;
  a: string;
  b: string;
}

/** Where a joint stands: its column from the left, and the gap under row `gap` that holds its label. */
export interface Seat {
  column: number;
  gap: number;
}

export interface PlacedJoint extends Joint {
  x: number;
  y: number;
  column: number;
  /** The rows it joins, from the top. */
  top: number;
  bottom: number;
}

/** `sx` to `hx` runs level at `sy`, then the line bends to `ex`, `ey`. */
export interface LineShape {
  sx: number;
  sy: number;
  hx: number;
  ex: number;
  ey: number;
}

export interface MapLine extends LineShape {
  key: string;
  row: string;
  /** The conflict it runs into, or `null` where it runs to the base branch or stops. */
  pair: string | null;
}

const FEW_BRANCHES = 3;
const PITCH = { clash: 56, quiet: 30, calm: 56 } as const;
const PITCH_OF_FEW = { clash: 80, quiet: 56, calm: 128 } as const;
const BETWEEN_GROUPS = 24;

const LINE_AFTER_NAME = 16;
const JOINTS_AFTER_NAMES = 28;
const FIRST_JOINT = { least: 110, share: 0.36, most: 420 } as const;
/** From where a line leaves its row to the joint it bends into. */
const BEND = 70;
export const KNOT_RADIUS = 10;
export const LABEL_AFTER_JOINT = 20;
const CLEAR_OF_LABEL = 12;
const SHARED_CLEAR = 48;
const LEAST_LABEL = 72;
const BASE_FROM_RIGHT = 14;
export const BASE_WORDS_FROM_RIGHT = 38;

/** The height of each row's line, and of the map, from the rows alone. */
export function rowHeights(rows: readonly MapRow[]): { ys: number[]; height: number; isCalm: boolean } {
  const clashing = rows.filter((row) => row.standing === 'clash').length;
  const isCalm = rows.every((row) => row.standing === 'untried' || row.standing === 'arrives');
  const { clash, quiet, calm } = rows.length <= FEW_BRANCHES ? PITCH_OF_FEW : PITCH;
  const pitch = isCalm ? calm : quiet;
  const under = clashing === 0 ? 0 : clashing * clash + BETWEEN_GROUPS;
  const ys = rows.map((_, index) => (index < clashing ? (index + 0.5) * clash : under + (index - clashing + 0.5) * pitch));
  const quietRows = rows.length - clashing;
  return { ys, height: quietRows === 0 ? clashing * clash : under + quietRows * pitch, isCalm };
}

/**
 * A seat for each joint. Two neighbours meet in the first column. Any other pair takes a later one, in a free
 * gap beside its branch with the fewer partners, so that only the busier branch's line runs far.
 * `isUpright`: the joint is drawn as one line from row to row, so two of a column may not pass each other.
 */
export function seatJoints(rows: readonly MapRow[], joints: readonly Joint[], isUpright: boolean): (Joint & Seat & { top: number; bottom: number })[] {
  const at = new Map(rows.map((row, index) => [rowKey(row), index]));
  const partners = new Map<string, number>();
  for (const { a, b } of joints) for (const branch of [a, b]) partners.set(branch, (partners.get(branch) ?? 0) + 1);
  const drawn = joints.flatMap((joint) => {
    const a = at.get(joint.a);
    const b = at.get(joint.b);
    if (a === undefined || b === undefined) return [];
    const isTopBusier = partners.get(a < b ? joint.a : joint.b)! > partners.get(a < b ? joint.b : joint.a)!;
    return [{ joint, top: Math.min(a, b), bottom: Math.max(a, b), isTopBusier }];
  });
  const taken: { column: number; from: number; to: number }[] = [];
  return drawn
    .map((each, listed) => ({ ...each, listed }))
    .sort((x, y) => x.bottom - x.top - (y.bottom - y.top) || x.listed - y.listed)
    .map(({ joint, top, bottom, isTopBusier }) => {
      const gaps = Array.from({ length: bottom - top }, (_, index) => (isTopBusier ? bottom - 1 - index : top + index));
      for (let column = bottom - top === 1 ? 0 : 1; ; column += 1) {
        const gap = gaps.find((each) => {
          const [from, to] = isUpright ? [top, bottom - 1] : [each, each];
          return !taken.some((other) => other.column === column && from <= other.to && to >= other.from);
        });
        if (gap === undefined) continue;
        taken.push({ column, from: isUpright ? top : gap, to: isUpright ? bottom - 1 : gap });
        return { ...joint, column, gap, top, bottom };
      }
    });
}

export interface MergeMapInput {
  rows: readonly MapRow[];
  joints: readonly Joint[];
  /** Conflicts, whose lines bend into the joint, or pairs that share files, joined by an upright line. */
  joined: 'conflict' | 'shared';
  /** Of the box the map stands in. */
  width: number;
  nameWidths: ReadonlyMap<string, number>;
  labelWidths: ReadonlyMap<string, number>;
}

export interface MergeMapLayout {
  /** Wider than the box only where the columns do not fit it; the map then scrolls sideways. */
  width: number;
  height: number;
  ys: number[];
  isCalm: boolean;
  baseX: number;
  firstJointX: number;
  /** What a label may take before its name is cut. */
  labelMaxWidth: number;
  joints: PlacedJoint[];
  lines: MapLine[];
}

/** The map from measured names: lines bend only between two columns of labels, never over one. */
export function mergeMapLayout({ rows, joints, joined, width, nameWidths, labelWidths }: MergeMapInput): MergeMapLayout {
  const { ys, height, isCalm } = rowHeights(rows);
  const seated = seatJoints(rows, joints, joined === 'shared');
  const columnCount = Math.max(0, ...seated.map(({ column }) => column + 1));
  const clearance = joined === 'shared' ? SHARED_CLEAR - LABEL_AFTER_JOINT : BEND + CLEAR_OF_LABEL;
  const widest = Array.from({ length: columnCount }, (_, column) => Math.max(0, ...seated.filter((each) => each.column === column).map(({ id }) => labelWidths.get(id) ?? 0)));

  const nameOf = (row: MapRow) => nameWidths.get(rowKey(row)) ?? 0;
  const left = Math.max(0, ...rows.map(nameOf)) + JOINTS_AFTER_NAMES;
  const baseWords = Math.max(0, ...rows.map((row) => (isBranch(row) && row.standing === 'clash' && row.baseClash ? (labelWidths.get(row.baseClash.id) ?? 0) + BASE_WORDS_FROM_RIGHT : 0)));
  const keptRight = Math.max(BASE_FROM_RIGHT + JOINTS_AFTER_NAMES, baseWords + CLEAR_OF_LABEL);
  const fixed = columnCount * LABEL_AFTER_JOINT + Math.max(0, columnCount - 1) * clearance;
  const wanted = Math.min(FIRST_JOINT.most, Math.max(FIRST_JOINT.least, FIRST_JOINT.share * (width - left)));
  const labels = widest.reduce((sum, each) => sum + each, 0);
  const spare = width - keptRight - left - fixed - labels;
  const firstJointX = left + Math.max(FIRST_JOINT.least, Math.min(wanted, spare));
  const labelMaxWidth = columnCount === 0 ? width : Math.max(LEAST_LABEL, shareOf(width - keptRight - firstJointX - fixed, widest));

  const xs: number[] = [];
  widest.forEach((each, column) => {
    xs.push(column === 0 ? firstJointX : xs[column - 1]! + LABEL_AFTER_JOINT + Math.min(widest[column - 1]!, labelMaxWidth) + clearance);
  });
  const jointsEnd = columnCount === 0 ? 0 : xs.at(-1)! + LABEL_AFTER_JOINT + Math.min(widest.at(-1)!, labelMaxWidth);
  const mapWidth = Math.max(width, jointsEnd + keptRight);
  const baseX = mapWidth - BASE_FROM_RIGHT;

  const placed = seated.map(({ gap, ...joint }): PlacedJoint => ({ ...joint, x: xs[joint.column]!, y: (ys[gap]! + ys[gap + 1]!) / 2 }));
  const lines = rows.flatMap((row, index): MapLine[] => {
    const key = rowKey(row);
    const from = { row: key, sx: nameOf(row) + LINE_AFTER_NAME, sy: ys[index]! };
    const level = (end: number, name: string, pair: string | null): MapLine => ({ ...from, key: `${key}\n${name}`, pair, hx: end, ex: end, ey: from.sy });
    const bends = joined === 'conflict' ? placed.filter(({ a, b }) => a === key || b === key) : [];
    const own = bends.map((joint): MapLine => ({ ...from, key: `${key}\n${joint.id}`, pair: joint.id, hx: joint.x - BEND, ex: joint.x - KNOT_RADIUS - 1, ey: joint.y }));
    if (isBranch(row) && row.baseClash) return [...own, level(baseX - KNOT_RADIUS - 1, row.baseClash.id, row.baseClash.id)];
    if (row.standing === 'untried') return [level(firstJointX - CLEAR_OF_LABEL, 'stops', null)];
    if (row.standing === 'arrives') return [level(baseX - 5, 'arrives', null)];
    return own;
  });
  return { width: mapWidth, height, ys, isCalm, baseX, firstJointX, labelMaxWidth, joints: placed, lines };
}

/** The most each of `widths` may take so that together they fit `room`: short ones give theirs to the long. */
function shareOf(room: number, widths: readonly number[]): number {
  const rising = [...widths].sort((a, b) => a - b);
  let left = room;
  for (const [index, each] of rising.entries()) {
    const share = left / (rising.length - index);
    if (each > share) return Math.floor(share);
    left -= each;
  }
  return Math.max(rising.at(-1) ?? 0, 0) || LEAST_LABEL;
}

export const pathOf = ({ sx, sy, hx, ex, ey }: LineShape): string =>
  `M${sx} ${sy}H${hx}C${hx + (ex - hx) * 0.68} ${sy} ${hx + (ex - hx) * 0.58} ${ey} ${ex} ${ey}`;

/** `from` on its way to `to`; `progress` runs from 0 to 1. */
export function between(from: LineShape, to: LineShape, progress: number): LineShape {
  const at = (side: keyof LineShape) => from[side] + (to[side] - from[side]) * progress;
  return { sx: at('sx'), sy: at('sy'), hx: at('hx'), ex: at('ex'), ey: at('ey') };
}
