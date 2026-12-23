import type { FieldFolder, FieldRead } from '@/shared/lib/work-status/tauri-work-status-field';

const STEPS_PER_PX = 16;
const HOLE = 0xffff;
/** Under this many files the dots stand far apart, and dots and lights are drawn larger. */
const FEW_FILES = 1200;
const DOT_OF_PITCH = 0.22;
const LEAST_DOT_RADIUS = 0.6;
const LARGEST_DOT_RADIUS = { many: 1.8, few: 3.5 };
/** Rust draws no word for the pooled plate; it has room for one over this height. */
const POOLED_NAME_OVER_PX = 40;

export interface Point { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

/** A field answer opened for drawing and for finding the dot under the pointer. */
export interface FieldGeometry {
  generation: number;
  files: number;
  filesPerDot: number;
  isOfFew: boolean;
  plates: readonly FieldFolder[];
  /** By dot, in px; `NaN` for a hole. */
  x: Float32Array;
  y: Float32Array;
  /** By dot: the distance to its neighbour. */
  pitch: Float32Array;
  /** One for every dot, by the closest neighbours of the field: a larger dot would read as a larger file. */
  dotRadius: number;
  /** By dot: the innermost plate it stands on. */
  home: Uint16Array;
}

/** O(dots). */
export function openGeometry(read: FieldRead): FieldGeometry {
  const bytes = Uint8Array.from(atob(read.positions), letter => letter.charCodeAt(0));
  const pairs = new DataView(bytes.buffer);
  const dots = Math.floor(bytes.length / 4);
  const [x, y, pitch, home] = [new Float32Array(dots), new Float32Array(dots), new Float32Array(dots), new Uint16Array(dots)];
  for (let dot = 0; dot < dots; dot += 1) {
    const [across, down] = [pairs.getUint16(dot * 4, true), pairs.getUint16(dot * 4 + 2, true)];
    const isHole = across === HOLE && down === HOLE;
    x[dot] = isHole ? Number.NaN : across / STEPS_PER_PX;
    y[dot] = isHole ? Number.NaN : down / STEPS_PER_PX;
  }
  for (const leaf of read.leaves) pitch.fill(leaf.pitch, leaf.firstDot, leaf.firstDot + leaf.dots);
  for (const level of [1, 2]) {
    read.folders.forEach((plate, index) => {
      if (plate.level === level) home.fill(index, plate.firstDot, plate.firstDot + plate.dots);
    });
  }
  const isOfFew = read.files < FEW_FILES;
  const closest = Math.min(...read.leaves.map(leaf => leaf.pitch));
  const dotRadius = Math.min(isOfFew ? LARGEST_DOT_RADIUS.few : LARGEST_DOT_RADIUS.many, Math.max(LEAST_DOT_RADIUS, closest * DOT_OF_PITCH));
  return { generation: read.generation, files: read.files, filesPerDot: read.filesPerDot, isOfFew, plates: read.folders, x, y, pitch, dotRadius, home };
}

export const pointOf = (field: FieldGeometry, dot: number): Point => ({ x: field.x[dot]!, y: field.y[dot]! });
export const homeOf = (field: FieldGeometry, dot: number): Box => field.plates[field.home[dot]!]!;

/** How large a light stands, against one in a grid of 7.2 px. */
export function lightSize(field: FieldGeometry, dot: number): number {
  return Math.min(1.25, Math.max(0.8, field.pitch[dot]! / 7.2)) * (field.isOfFew ? 1.5 : 1);
}
/** Of a light and of the ring round it, for a size of 1. */
export const LIGHT_RADIUS = 3.1;
export const RING_RADIUS = 5.6;

/** The nearest of `dots` within `reach` px of `point`; `null` when none is. O(dots). */
export function nearestDot(field: FieldGeometry, dots: Iterable<number>, point: Point, reach: number): number | null {
  let nearest: number | null = null;
  let least = reach * reach;
  for (const dot of dots) {
    const [dx, dy] = [field.x[dot]! - point.x, field.y[dot]! - point.y];
    const away = dx * dx + dy * dy;
    // A hole is no number away, so it is never nearer.
    if (away <= least) [nearest, least] = [dot, away];
  }
  return nearest;
}

/** The dot whose own cell of the grid holds `point`; `null` between grids. O(dots). */
export function dotUnder(field: FieldGeometry, point: Point): number | null {
  const dot = nearestDot(field, field.x.keys(), point, Infinity);
  if (dot === null) return null;
  const reach = Math.max(LARGEST_DOT_RADIUS.few, field.pitch[dot]! * 0.75);
  return Math.hypot(field.x[dot]! - point.x, field.y[dot]! - point.y) <= reach ? dot : null;
}

/** The widths of a letter in a root plate's name and in an inner one's, rounded up. */
const NAME_LETTER_PX = { 1: 8, 2: 7 };

/** How many characters wide `text` is: a Hangul, kana or Chinese letter counts two. */
export function cellsOf(text: string): number {
  let cells = 0;
  for (const letter of text) cells += letter >= '\u1100' && letter !== '…' ? 2 : 1;
  return cells;
}

export interface PlateName extends Box { name: string; level: 1 | 2; key: string }

/** The names drawn on the plates, `other` for the pooled one, each in the box its line takes. */
export function plateNames(field: FieldGeometry, other: string): PlateName[] {
  return field.plates.flatMap((plate, index) => {
    const name = plate.kind === 'other' && plate.h > POOLED_NAME_OVER_PX ? other : plate.name;
    if (!name) return [];
    const [left, h] = plate.level === 1 ? [8, 20] : [7, 16];
    const w = Math.min(plate.w - left - 4, cellsOf(name) * NAME_LETTER_PX[plate.level] + 8);
    return [{ name, level: plate.level, key: `${index}:${name}`, x: plate.x + left, y: plate.y + 3, w, h }];
  });
}
