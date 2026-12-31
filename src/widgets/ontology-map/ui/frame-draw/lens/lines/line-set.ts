import type { Box, NameSide } from "../../../../dial/dial-shapes";
import type { MapLensMark } from "../lens-view";
import { emptyArcPath, type ArcPath } from "../../../../flat-graph/marks";
import type { Bow } from "./bow";
import { stillLook, type LineLook } from "./line-look";
import type { NumberPlace } from "./number-place";
import type { StubPlace } from "./stub-place";

/**
 * One line a lens draws between two concepts: `to` is null for a folder that is not on the map, and
 * `number` is its place in the lens's list, null for the weaker line after the fifth.
 */
export interface MapLensLine {
  from: string;
  to: string | null;
  number: 1 | 2 | 3 | 4 | 5 | null;
}

/** What a line keeps from the moment it was first placed until it leaves. */
export interface HeldLine {
  bow: Bow | null;
  number: NumberPlace | null;
  look: LineLook;
  /** Whether the longest wait placed it on a moving map, so it chooses its bow once more where the camera lands. */
  isProvisional: boolean;
  /** When it was placed on the still map and began to fade in; null while the camera has yet to land. */
  bornAt: number | null;
  /** The line as it is drawn, from disc to disc as they stand now. */
  path: ArcPath;
  /** The same line between the discs at rest, by which everything takes its place, so pointing at a disc moves nothing. */
  still: ArcPath;
}

/** The lines the lens draws. The frames write everything that is not read only; the pointer moves by `pointAtLine`. */
export interface LensLineSet {
  /** The strongest first and the weaker one last. */
  readonly lines: readonly MapLensLine[];
  readonly chosen: string | null;
  readonly arrivedAt: number;
  /** Every concept a line stands on, a folded one by what is drawn for it; no figure keeps room after its name. */
  stands: ReadonlyMap<string, number>;
  /** The side of its disc each end's name keeps, by the concept a line stands on. */
  sides: ReadonlyMap<string, NameSide>;
  /** Whether everything stands where this camera, this free map and these lines put it. */
  isArranged: boolean;
  /** The free map as last seen. */
  free: Box | null;
  readonly held: Map<string, HeldLine>;
  /** By the concept a stub leaves. */
  readonly stubs: Map<string, StubPlace>;
  seen: { x: number; y: number; scale: number; since: number } | null;
  underPointer: string | null;
  /** The disc each end was last told to stand on; null before the first telling. */
  told: ReadonlyMap<string, string> | null;
  readonly tellStands: ((stands: ReadonlyMap<string, string>) => void) | null;
  /** The same object for every set of one map. */
  readonly sight: LineSight;
  /** Wakes a sleeping map, so a change of look runs its course. */
  readonly wake: () => void;
}

/** The ends a choice wants to see, looked for once the lines stand: `show` runs where one of them, or the chosen number, is out of sight, else `keep`. */
export interface LineSight {
  wanted: { ends: readonly string[]; show: () => void; keep: () => void } | null;
}

/** Names a line. Two concepts keep their line's bow when its number changes. */
export function lineKey(line: MapLensLine): string {
  return line.to === null ? `${line.from}>#${line.number ?? ""}` : `${line.from}>${line.to}`;
}

const NO_FIGURES = 0;
const place = (line: MapLensLine): number => line.number ?? Infinity;

function endsOf(lines: readonly MapLensLine[]): string[] {
  return lines.flatMap(({ from, to }) => (to === null ? [from] : [from, to]));
}

/** The lines' ends as the lens's marks: lit and framed, with nothing counted and no rank drawn. */
export function lineEndMarks(lines: readonly MapLensLine[]): MapLensMark[] {
  return [...new Set(endsOf(lines))].map((conceptId) => ({ conceptId, count: 0, rank: 1, level: true }));
}

function hasSameLines({ lines: before }: LensLineSet, lines: readonly MapLensLine[]): boolean {
  const known = new Set(before.map((line) => `${lineKey(line)} ${line.number}`));
  return lines.length === before.length && lines.every((line) => known.has(`${lineKey(line)} ${line.number}`));
}

/** The set for `lines`; a line that was drawn before keeps where it stood, and the same lines handed over again keep everything. O(lines). */
export function nextLineSet(previous: LensLineSet | null, lines: readonly MapLensLine[], chosen: MapLensLine | null, { now, wake, tellStands = null, sight = { wanted: null } }: { now: number } & Pick<LensLineSet, "wake"> & Partial<Pick<LensLineSet, "tellStands" | "sight">>): LensLineSet {
  if (previous && hasSameLines(previous, lines)) return withChosenLine(previous, chosen);
  const held = new Map<string, HeldLine>();
  for (const line of lines) {
    const key = lineKey(line);
    held.set(key, previous?.held.get(key) ?? { bow: null, number: null, look: stillLook(), isProvisional: false, bornAt: null, path: emptyArcPath(), still: emptyArcPath() });
  }
  return {
    lines: [...lines].sort((a, b) => place(a) - place(b)),
    chosen: keyAmong(held, chosen), arrivedAt: now,
    stands: new Map(endsOf(lines).map((id) => [id, NO_FIGURES])),
    sides: previous?.sides ?? new Map(), isArranged: false, free: previous?.free ?? null,
    held, stubs: new Map(previous?.stubs), seen: previous?.seen ?? null, underPointer: null, told: null, tellStands, sight, wake,
  };
}

/** The same lines with another one chosen. */
export function withChosenLine(set: LensLineSet, chosen: MapLensLine | null): LensLineSet {
  const key = keyAmong(set.held, chosen);
  return key === set.chosen ? set : { ...set, chosen: key };
}

/** Tells the lines which one the pointer is on; null for none. */
export function pointAtLine(set: LensLineSet, key: string | null): void {
  if (set.underPointer === key) return;
  set.underPointer = key;
  set.wake();
}

/** Tells which disc each end stands on, only when one of them stands on another. O(ends). */
export function tellStandsOf(set: LensLineSet, stands: ReadonlyMap<string, { id: string }>): void {
  if (set.tellStands === null) return;
  const { told } = set;
  if (told !== null && told.size === stands.size && [...stands].every(([end, { id }]) => told.get(end) === id)) return;
  set.told = new Map([...stands].map(([end, { id }]) => [end, id]));
  set.tellStands(set.told);
}

/** The concepts the last frame's lines stood on, the same map while they stay, so the names are not placed again. */
export function standOn(set: LensLineSet, ids: ReadonlySet<string>): void {
  if (ids.size === set.stands.size && [...ids].every((id) => set.stands.has(id))) return;
  set.stands = new Map([...ids].map((id) => [id, NO_FIGURES]));
}

function keyAmong(held: ReadonlyMap<string, HeldLine>, line: MapLensLine | null): string | null {
  const key = line === null ? null : lineKey(line);
  return key !== null && held.has(key) ? key : null;
}
