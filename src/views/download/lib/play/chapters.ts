import type { Box } from './moments';
import { GLIDE } from './light';

/** The six subjects under the played window: words, and a scene of three beats that shows them in the app. */
export const CHAPTERS = ['tasks', 'waiting', 'report', 'overlap', 'merge', 'accounts'] as const;
export type ChapterId = (typeof CHAPTERS)[number];
export const BEATS = [0, 1, 2] as const;
export type BeatIndex = (typeof BEATS)[number];

/** A part of the window that comes forward to be read at its own size. */
export interface ForePart {
  picture: string;
  box: Box;
  /** What to read in it, from its own corner; without it all of it is lit. */
  lit?: Box;
}
export interface Beat {
  /** The window's picture by name, and where the light rests on it. */
  picture: string;
  lit: readonly Box[];
  part?: ForePart;
  /** On a phone the part stands alone, in one slot for the whole chapter. */
  phone: { picture: string; lit: readonly Box[] };
}
export type Chapters = Readonly<Record<ChapterId, readonly Beat[]>>;

/** The part each scene ends on, for a page whose code does not run: a file by itself, whole. */
export const ENDS_ON: Readonly<Record<ChapterId, string>> = { tasks: 'part-told', waiting: 'part-instead', report: 'part-changes', overlap: 'part-map', merge: 'part-merged', accounts: 'part-everyTask' };

export const STAGE = [1488, 800] as const;
export const PHONE_WIDTH = 358;
/** The slots of the phone's parts: as high as the highest part of each chapter in either language. */
export const PHONE_SLOTS: Readonly<Record<ChapterId, number>> = { tasks: 372, waiting: 404, report: 296, overlap: 404, merge: 404, accounts: 384 };

const BEGINS_MS = 350;
/** How long each beat is read. */
const READ_MS = [2300, 2500] as const;
export const FORWARD_MS = 620;
/** When each beat of a scene that plays by itself begins, and when it has come to rest. */
export const BEAT_STARTS: readonly number[] = [BEGINS_MS, BEGINS_MS + READ_MS[0], BEGINS_MS + READ_MS[0] + READ_MS[1]];
export const RESTS_AT_MS = BEAT_STARTS[2]! + FORWARD_MS + 300;

/** A scene waits to be seen, plays once by itself, and rests. */
export interface Scene {
  is: 'waits' | 'plays' | 'rests';
  beat: BeatIndex | null;
  /** The beat is shown without a movement. */
  isAtOnce: boolean;
  /** Counts the plays, so that a second one begins anew. */
  run: number;
}
export type SceneEvent = { kind: 'seen' | 'left' | 'replay' | 'over' } | { kind: 'beat' | 'chosen'; beat: BeatIndex };
export const UNSEEN: Scene = { is: 'waits', beat: null, isAtOnce: true, run: 0 };
/** Where a scene stands for whoever asked for no movement, before any press. */
export const STILL: Scene = { is: 'rests', beat: 2, isAtOnce: true, run: 0 };

export function happen(scene: Scene, event: SceneEvent): Scene {
  switch (event.kind) {
    case 'seen':
      return scene.is === 'waits' ? { ...scene, is: 'plays', run: scene.run + 1 } : scene;
    case 'left':
      return scene.is === 'plays' ? { ...scene, is: 'rests', beat: 2, isAtOnce: true } : scene;
    case 'beat':
      return scene.is === 'plays' ? { ...scene, beat: event.beat, isAtOnce: scene.beat === event.beat } : scene;
    case 'over':
      return scene.is === 'plays' ? { ...scene, is: 'rests' } : scene;
    case 'chosen':
      return { ...scene, is: 'rests', beat: event.beat, isAtOnce: false };
    case 'replay':
      return { is: 'plays', beat: 0, isAtOnce: true, run: scene.run + 1 };
  }
}

/** How much of a stage must be seen before it plays, and below which it is left. */
const PLAYS_FROM = 0.6;
const LEFT_BELOW = 0.2;
export interface Seen { share: number; fromMiddle: number }
/** The one scene that may move: the one that plays goes on while it can be seen, else the nearest to the middle. */
export function whoseTurn(seen: ReadonlyMap<ChapterId, Seen>, now: ChapterId | null, isNowPlaying: boolean): ChapterId | null {
  const kept = now !== null && (seen.get(now)?.share ?? 0) >= LEFT_BELOW ? now : null;
  if (kept && isNowPlaying) return kept;
  const near = [...seen].filter(([, { share }]) => share >= PLAYS_FROM).sort(([, one], [, other]) => one.fromMiddle - other.fromMiddle);
  return near[0]?.[0] ?? kept;
}

export interface Stands { x: number; y: number; scale: number }
/** Air kept between a part and the window's edge. */
const EDGE = 16;
/** Where a part stands in the window, on a stage so many pixels wide. */
export const atHome = ({ box: [x, y] }: ForePart, across: number): Stands => ({ x: (x * across) / STAGE[0], y: (y * across) / STAGE[0], scale: across / STAGE[0] });
/** Where it ends: at its own true size or as large as the stage allows, its middle where it was, whole on the stage. */
export function comeForward({ box: [x, y, width, height] }: ForePart, across: number, down: number): Stands {
  const share = across / STAGE[0];
  const scale = Math.min(1, (across - 2 * EDGE) / width, (down - 2 * EDGE) / height);
  const [wide, high] = [width * scale, height * scale];
  const inside = (at: number, size: number, room: number) => Math.round(Math.min(room - EDGE - size, Math.max(EDGE, at - size / 2)));
  return { x: inside((x + width / 2) * share, wide, across), y: inside((y + height / 2) * share, high, down), scale };
}

export const FORWARD = { duration: FORWARD_MS, easing: GLIDE } as const;
