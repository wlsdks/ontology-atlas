import figureClips from './figure-clips.json';

import type { MoruSize } from './body';
import type { MoruState } from './shown-state';

export type FigureClip = keyof typeof figureClips;
export type FigureFace = 'portrait' | 'working' | 'waiting' | 'done' | 'failed';

export interface FigureCell {
  clip: FigureClip;
  cell: number;
}

/** Cells of one clip played once, in order, each for the time the drawing gives it. */
export interface CellRun {
  clip: FigureClip;
  from: number;
  to: number;
}

export const cellDurations = (clip: FigureClip): readonly number[] => figureClips[clip];

export const cellSheetUrl = (clip: FigureClip, size: 64 | 128): string => `/brand/moru-figure/${clip}-${size}.png`;
export const faceUrl = (face: FigureFace): string => `/brand/moru-figure/face-${face}-32.png`;

const TYPING: FigureCell = { clip: 'desk-type', cell: 6 };

export const HELD_CELL: Readonly<Record<MoruState, FigureCell>> = {
  resting: { clip: 'blink', cell: 0 },
  working: TYPING,
  quiet: TYPING,
  waiting: { clip: 'await-permission', cell: 5 },
  done: { clip: 'reply-ready', cell: 16 },
  failed: { clip: 'cut-off', cell: 14 },
};

export const FACE: Readonly<Record<MoruState, FigureFace>> = {
  resting: 'portrait',
  working: 'working',
  quiet: 'working',
  waiting: 'waiting',
  done: 'done',
  failed: 'failed',
};

const STARTS_TYPING: CellRun = { clip: 'desk-type', from: 1, to: 6 };

const ARRIVING_RUNS: Readonly<Record<MoruState, readonly CellRun[]>> = {
  resting: [],
  working: [STARTS_TYPING],
  quiet: [],
  waiting: [{ clip: 'heads-up', from: 0, to: 14 }, { clip: 'await-permission', from: 1, to: 5 }],
  done: [{ clip: 'reply-ready', from: 1, to: 16 }],
  failed: [{ clip: 'cut-off', from: 1, to: 14 }],
};

const THANKS_RUNS: readonly CellRun[] = [
  { clip: 'await-permission', from: 19, to: 22 }, { clip: 'thanks', from: 1, to: 8 }, { clip: 'thanks', from: 20, to: 22 }, STARTS_TYPING,
];
const PROUD_RUNS: readonly CellRun[] = [
  { clip: 'desk-type', from: 29, to: 31 }, { clip: 'proud', from: 1, to: 8 }, { clip: 'proud', from: 18, to: 22 },
];

/** What he has reason for beside his state. */
export interface MoruReason {
  /** The person allowed what he asked for, the first time in this turn. */
  isThankful: boolean;
  /** The answer that came changed concepts of the map. */
  isProud: boolean;
}

/** What he plays as one state follows another, before he holds the new one. */
export function arrivingRuns(before: MoruState, state: MoruState, { isThankful, isProud }: MoruReason): readonly CellRun[] {
  if (before === 'quiet' && state === 'working') return [];
  if (before === 'waiting' && state === 'working' && isThankful) return THANKS_RUNS;
  if (state === 'done' && isProud && (before === 'working' || before === 'quiet')) return [...PROUD_RUNS, ...ARRIVING_RUNS.done];
  return ARRIVING_RUNS[state];
}

export const LAUGH_RUN: CellRun = { clip: 'giggle', from: 1, to: 22 };
export const NEW_STEP_RUN: CellRun = { clip: 'desk-type', from: 5, to: 24 };

export const NOTICED: FigureCell = { clip: 'heads-up', cell: 20 };
export const PRESSED: FigureCell = { clip: 'glide', cell: 2 };
export const LIFTED: FigureCell = { clip: 'picked-up', cell: 6 };
export const DOZING: FigureCell = { clip: 'nod-off', cell: 11 };

const SHOWN_CLIPS = ['blink', 'desk-type', 'await-permission', 'reply-ready', 'cut-off', 'heads-up', 'picked-up', 'giggle', 'thanks', 'proud'] as const;
const FLIGHT_CLIPS = ['glide', 'galumph-left'] as const;

/** Every image the next press could need, so none is decoded in the middle of a movement. */
export function figureImages(size: MoruSize): string[] {
  const faces = (['portrait', 'working', 'waiting', 'done', 'failed'] as const).map(faceUrl);
  const flight = FLIGHT_CLIPS.map((clip) => cellSheetUrl(clip, 64));
  if (size === 32) return [...faces, ...flight];
  const own = [...SHOWN_CLIPS, ...FLIGHT_CLIPS].map((clip) => cellSheetUrl(clip, size));
  return [...new Set([...faces, ...flight, ...own])];
}
