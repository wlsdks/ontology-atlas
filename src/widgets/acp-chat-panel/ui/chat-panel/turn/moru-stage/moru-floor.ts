import nativeRows from '@/shared/ui/marks/moru/moru-native-rows.json';

/** A native cell's side in exported pixels; the stage draws it one CSS pixel per exported pixel. */
export const CELL_PX = nativeRows.cell;

export type TravelDirection = 'right' | 'left';
export type TravelRow = 'galumph' | 'galumph-left';

/** One pose the floor shows: the row, its cell, how long it stays, and how far the cell moved to reach it. */
export interface FloorPose {
  row: string;
  cell: number;
  ms: number;
  dx: number;
  /** The last pose of a stride: travel may end here and turn to rest without a jump. */
  strideEnd?: boolean;
}

/**
 * How each travel row is cut: the poses that turn Moru toward the way it goes, the stride poses it
 * repeats (alternating when there are two), and the poses that turn it back to face the viewer's right.
 * Moru rests facing right, so travelling right needs no turn; to the left it turns through the
 * catalogue's pose facing the viewer.
 */
const TRAVEL: Readonly<Record<TravelDirection, { row: TravelRow; enter: readonly number[]; strides: readonly (readonly number[])[]; exit: readonly number[] }>> = {
  right: { row: 'galumph', enter: [0], strides: [range(1, 10), range(12, 21)], exit: [22, 23] },
  left: { row: 'galumph-left', enter: range(0, 5), strides: [range(6, 11)], exit: range(18, 23) },
};

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

type Contacts = readonly (readonly number[])[];
const FLOOR = nativeRows.floor as Readonly<Record<TravelRow, Contacts>>;
const DURATIONS = nativeRows.durationsMs as Readonly<Record<string, readonly number[]>>;

/**
 * The whole pixels the cell moves from pose `from` to pose `to` so one floor contact stays where it
 * was: when the leading contact draws back it is the planted one and the body follows it; otherwise
 * the trailing contact is planted while the front reaches. Contacts are `[rear left, rear right, front
 * left, front right]` as the export lists them, left to right on the floor line.
 */
export function plantedStep(contacts: Contacts, from: number, to: number, direction: TravelDirection): number {
  const before = contacts[from]!, after = contacts[to]!;
  if (direction === 'right') return after[3]! < before[3]! ? before[3]! - after[3]! : before[0]! - after[0]!;
  return after[0]! > before[0]! ? before[0]! - after[0]! : before[3]! - after[3]!;
}

/** The poses of `strides` strides in `direction`, with the turn in place before and after. O(strides). */
export function travelPoses(direction: TravelDirection, strides: number): FloorPose[] {
  const { row, enter, strides: cycle, exit } = TRAVEL[direction];
  const contacts = FLOOR[row];
  const poses: FloorPose[] = [];
  const add = (cell: number, moves: boolean, strideEnd = false) => {
    const previous = poses.at(-1);
    poses.push({ row, cell, ms: DURATIONS[row]![cell]!, dx: previous && moves ? plantedStep(contacts, previous.cell, cell, direction) : 0, ...(strideEnd ? { strideEnd } : {}) });
  };
  for (const cell of enter) add(cell, false);
  for (let stride = 0; stride < strides; stride += 1) {
    const cells = cycle[stride % cycle.length]!;
    cells.forEach((cell, index) => add(cell, true, index === cells.length - 1));
  }
  exit.forEach((cell, index) => add(cell, index === 0));
  return poses;
}

/** How far `strides` strides carry Moru, in exported pixels, negative to the left. */
export function travelDistance(direction: TravelDirection, strides: number): number {
  return travelPoses(direction, strides).reduce((sum, pose) => sum + pose.dx, 0);
}

/** The poses of one act in place, each held as the catalogue times it. */
export function actPoses(row: string): FloorPose[] {
  const durations = DURATIONS[row];
  if (!durations) throw new Error(`no native row is called ${row}`);
  return durations.map((ms, cell) => ({ row, cell, ms, dx: 0 }));
}

/** How far from the floor's centre the cell may stand, in whole pixels, so no pose is clipped at either end. */
export function floorReach(floorWidthPx: number): number {
  return Math.max(0, Math.floor((floorWidthPx - CELL_PX) / 2));
}
