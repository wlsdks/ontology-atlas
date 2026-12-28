import { between, easeInOut, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import { EDITS, FILE_READ_FIRST, MINUTES_TAKEN } from './example';

/** When everything in the window happens, in seconds from the first letter of the task. */

export const TOTAL_MS = 5450;
/** The play opens on a sentence that is already half written. */
const ALREADY_WRITTEN = 0.5;

const START_READY = 0.95;
const CARET_GONE = 1.2;
const FINISHED = 4;

/** When each line of the conversation, and the changed file beside it, arrives. */
export const ARRIVES = { read: 1.95, changed: 2.35, edits: [2.4, 2.75, 3.1], ran: 3.45 } as const;

/** The first line is written lowest; it moves up a line's height just before each new line comes in above it. */
const ROOM_MADE = [
  { from: 2.12, to: 2.35, height: 30 },
  { from: 2.14, to: 2.38, height: 26 },
  { from: 2.52, to: 2.75, height: 26 },
  { from: 2.87, to: 3.1, height: 26 },
  { from: 3.22, to: 3.45, height: 30 },
] as const;

/** Everything but what was left out fades to this for a breath. */
const DIMMED = 0.34;

/** What the parts of the window need to know about one instant. */
export interface Moment {
  t: number;
  /** The share of the task that is typed. */
  typed: number;
  caretShown: boolean;
  startReady: boolean;
  startPress: number;
  /** The form's controls, until the task leaves it. */
  controls: number;
  /** The task on its way from the form to the conversation; `sent` once it is there. */
  travel: number;
  sent: boolean;
  formBackdrop: number;
  /** The new job taking its place in the list. */
  listed: number;
  jobShown: number;
  reportPanel: number;
  editsBegun: number;
  minutes: number;
  finished: boolean;
  /** The changed files making room for the report above them. */
  filesDown: number;
  /** The opacity of all but what was left out. */
  rest: number;
  /** What was left out: its light, and its coming forward. */
  lit: number;
  forward: number;
}

export function momentAt(ms: number): Moment {
  const t = ms / 1000 + ALREADY_WRITTEN;
  const travel = easeInOut(between(t, 1.32, 1.82));
  const breath = smooth(between(t, 4.62, 4.86)) * (1 - smooth(between(t, 5.05, 5.7)));
  return {
    t,
    typed: between(t, -0.02, 0.98),
    caretShown: t < CARET_GONE,
    startReady: t >= START_READY,
    startPress: Math.sin(Math.PI * between(t, 1.1, 1.3)),
    controls: 1 - between(t, 1.3, 1.4),
    travel,
    sent: travel >= 1,
    formBackdrop: 1 - between(t, 1.45, 1.8),
    listed: easeInOut(between(t, 1.4, 1.8)),
    jobShown: between(t, 1.6, 1.85),
    reportPanel: easeOut(between(t, 1.4, 1.95)),
    editsBegun: ARRIVES.edits.filter((at) => t >= at).length,
    minutes: Math.min(MINUTES_TAKEN, 1 + Math.floor((MINUTES_TAKEN - 1) * between(t, 1.9, 3.95))),
    finished: t >= FINISHED,
    filesDown: easeInOut(between(t, 4.1, 4.55)),
    rest: mix(1, DIMMED, breath),
    lit: easeOut(between(t, 5.02, 5.6)),
    forward: easeInOut(between(t, 5.02, 5.62)),
  };
}

export const arrival = (t: number, at: number, takes = 0.28): number => easeOut(between(t, at, at + takes));

/** How far down its place the first line of the conversation has come, in pixels. */
export const roomMade = (t: number): number => ROOM_MADE.reduce((sum, { from, to, height }) => sum + height * easeInOut(between(t, from, to)), 0);

export type Doing = { kind: 'file'; path: string } | { kind: 'tests' } | { kind: 'finished' };

/** What the job's row in the list says it is doing. */
export function doingAt({ t, finished, editsBegun }: Moment): Doing {
  if (finished) return { kind: 'finished' };
  if (t >= ARRIVES.ran) return { kind: 'tests' };
  // The row names a file as the conversation's line for it begins, the first one a moment earlier.
  if (t < ARRIVES.changed) return { kind: 'file', path: FILE_READ_FIRST.path };
  return { kind: 'file', path: EDITS[Math.max(1, editsBegun) - 1]!.path };
}
