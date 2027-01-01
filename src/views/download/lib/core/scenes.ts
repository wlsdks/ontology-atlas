import type { Box } from '../play/moments';
import { between, clamp, easeInOut, easeOut } from '../scene/easing';
import { pictureLocale } from '../play/places';

/** Five parts of the app on the download page: what comes in on each picture, in which order and how. */

export const SCENES = ['tickets', 'harness', 'computer', 'menuBar', 'constellation'] as const;
export type SceneId = (typeof SCENES)[number];
/** The menu bar's panel is no web page, so its picture is taken and put together another way. */
export type PicturedId = Exclude<SceneId, 'menuBar'>;
export type Form = 'wide' | 'phone';

/** One picture as the capture measured it; lengths are its own pixels. */
export interface MeasuredScene {
  readonly size: readonly [width: number, height: number];
  /** The colour it stands on in the app. */
  readonly ground: string;
  readonly pieces: Readonly<Record<string, Box>>;
}
export type MeasuredScenes = Readonly<Record<PicturedId, Readonly<Record<Form, MeasuredScene>>>>;

export const scenePicture = (scene: PicturedId, form: Form, moment: 'before' | 'done', locale: string): string => `/gateway/core/${scene}-${form}-${moment}.${pictureLocale(locale)}.webp`;

/** From which side a piece is uncovered; `iris` opens from its middle, `rise` comes up into its place. */
export type Way = 'right' | 'left' | 'down' | 'iris' | 'rise';
export interface Beat {
  piece: string;
  from: number;
  to: number;
  way: Way;
  /** As even as the time it stands for. */
  isEven?: boolean;
}

const SCORES: Readonly<Record<PicturedId, readonly Beat[]>> = {
  tickets: [
    { piece: 'first', from: 0, to: 0.14, way: 'right' },
    { piece: 'second', from: 0.14, to: 0.28, way: 'right' },
    { piece: 'count', from: 0.28, to: 0.34, way: 'right' },
    { piece: 'kept', from: 0.36, to: 0.46, way: 'right' },
    { piece: 'planned', from: 0.5, to: 0.64, way: 'right' },
    { piece: 'outside', from: 0.68, to: 0.84, way: 'right' },
    { piece: 'standing', from: 0.86, to: 0.93, way: 'right' },
    { piece: 'left', from: 0.88, to: 1, way: 'rise' },
  ],
  harness: [
    { piece: 'caller', from: 0, to: 0.26, way: 'down' },
    { piece: 'missing', from: 0.3, to: 0.56, way: 'down' },
    { piece: 'says', from: 0.6, to: 0.78, way: 'right' },
    { piece: 'flagged', from: 0.8, to: 0.88, way: 'right' },
    { piece: 'problems', from: 0.86, to: 1, way: 'rise' },
  ],
  computer: [
    { piece: 'chart', from: 0, to: 0.56, way: 'right', isEven: true },
    { piece: 'lanes', from: 0, to: 0.56, way: 'right', isEven: true },
    { piece: 'cpu', from: 0.56, to: 0.72, way: 'right' },
    { piece: 'gpu', from: 0.6, to: 0.76, way: 'right' },
    { piece: 'memory', from: 0.64, to: 0.8, way: 'right' },
    { piece: 'disk', from: 0.68, to: 0.84, way: 'right' },
    { piece: 'waits', from: 0.87, to: 0.94, way: 'right' },
    { piece: 'waiting', from: 0.92, to: 1, way: 'rise' },
  ],
  constellation: [
    { piece: 'days', from: 0, to: 0.5, way: 'left' },
    { piece: 'shape', from: 0.72, to: 1, way: 'iris' },
  ],
};

/** The beats of the pieces a picture has, spread over all of its time: a phone's holds fewer. */
export function scoreOf(scene: PicturedId, { pieces }: Pick<MeasuredScene, 'pieces'>): readonly Beat[] {
  const beats = SCORES[scene].filter(({ piece }) => piece in pieces);
  const [start, end] = [Math.min(...beats.map(({ from }) => from)), Math.max(...beats.map(({ to }) => to))];
  return beats.map((beat) => ({ ...beat, from: between(beat.from, start, end), to: between(beat.to, start, end) }));
}

export interface Pose {
  clipPath: string;
  opacity: number;
  transform: string;
}
const RISES_PX = 14;
/** From the middle of a box to its corner, in the unit of `circle()`. */
const TO_CORNER = 100;

/** How a piece looks once the picture has come to `at` of its way. */
export function poseOf({ from, to, way, isEven = false }: Beat, at: number): Pose {
  const come = between(at, from, to);
  const share = isEven ? come : way === 'iris' ? easeOut(come) : easeInOut(come);
  const covered = `${Math.round((1 - share) * 1000) / 10}%`;
  const clip: Record<Way, string> = {
    right: `inset(0 ${covered} 0 0)`, left: `inset(0 0 0 ${covered})`, down: `inset(0 0 ${covered} 0)`,
    iris: `circle(${Math.round(share * TO_CORNER * 10) / 10}%)`, rise: 'none',
  };
  return { clipPath: come === 1 ? 'none' : clip[way], opacity: way === 'rise' ? clamp(share * 1.4) : come === 0 ? 0 : 1, transform: way === 'rise' && come < 1 ? `translateY(${(1 - share) * RISES_PX}px)` : 'none' };
}
