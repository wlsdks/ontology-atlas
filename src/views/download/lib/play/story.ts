import { CARRIED, type Carried, type Form, type Moment } from './moments';

/** What a press, a jump and the app itself do to the story on the overview page. No clock and no page here. */

/** The six things a visitor does, in order; the story's end stands after them. */
export const STEPS = ['handOff', 'answer', 'report', 'overlap', 'merge', 'account'] as const;
export type Step = (typeof STEPS)[number];

/** Where the story opens when a visitor goes straight to a step. */
export const OPENS_AT: Readonly<Record<Step, Moment>> = { handOff: 'start', answer: 'waits', report: 'finished', overlap: 'goesOn', merge: 'branches', account: 'next' };

const NEXT: Readonly<Record<Exclude<Moment, 'end'>, Moment>> = {
  start: 'begins',
  // The app goes on by itself here; whoever presses before it is there goes past it.
  begins: 'asks', searches: 'asks', edits: 'asks', waits: 'asks',
  asks: 'allowed', allowed: 'report', finished: 'report',
  report: 'goesOn', goesOn: 'map', map: 'payments', payments: 'branches', branches: 'conflict', conflict: 'cancelled', cancelled: 'next', next: 'accounts', accounts: 'workAccount', workAccount: 'end',
};
export const nextOf = (at: Moment): Moment | null => (at === 'end' ? null : NEXT[at]);

const STEP_OF: Readonly<Record<Moment, number>> = {
  start: 0, begins: 0, searches: 0, edits: 0, waits: 1, asks: 1, allowed: 1, finished: 2, report: 2, goesOn: 3, map: 3, payments: 3, branches: 4, conflict: 4, cancelled: 5, next: 5, accounts: 5, workAccount: 5, end: 6,
};
/** The step a moment belongs to; one past the last when all are done. */
export const stepOf = (at: Moment): number => STEP_OF[at];

export interface ComesByItself {
  moment: Moment;
  afterMs: number;
  /** The visitor's turn again: the light, the needle and the words come with it. */
  isTurn: boolean;
}
const COMES: Partial<Record<Moment, readonly ComesByItself[]>> = {
  begins: [
    { moment: 'searches', afterMs: 430, isTurn: false },
    { moment: 'edits', afterMs: 900, isTurn: false },
    { moment: 'waits', afterMs: 1650, isTurn: true },
  ],
  allowed: [{ moment: 'finished', afterMs: 1150, isTurn: true }],
};
/** What the app shows by itself after a press, while nobody presses. */
export const comesAfter = (at: Moment): readonly ComesByItself[] => COMES[at] ?? [];

/** Whether the window waits for the visitor now; while the app goes on by itself neither needle nor light asks for a press. */
export const isVisitorsTurn = (at: Moment): boolean => at !== 'end' && at !== 'searches' && at !== 'edits' && comesAfter(at).length === 0;
/** The moment whose words name what there is to press; an early press is named as the turn it goes past. */
export const pressToldOf = (at: Moment): Told => (at === 'allowed' ? 'finished' : at === 'begins' || at === 'searches' || at === 'edits' ? 'waits' : at);

/** The moments with words of their own: two that pass keep the words before them. */
export type Told = Exclude<Moment, 'searches' | 'edits'>;
export const toldOf = (at: Moment): Told => (at === 'searches' || at === 'edits' ? 'begins' : at);
/** Two moments that say something else to whoever jumps to them than to whoever plays up to them. */
export const SAYS_ANEW_TO_A_JUMP = ['waits', 'finished', 'goesOn'] as const satisfies readonly Told[];

/** The moment, what brought it, and whose large words stand over it. */
export interface Played {
  at: Moment;
  by: Happened['kind'];
  headline: { of: Told; isJump: boolean };
}
export const START: Played = { at: 'start', by: 'jump', headline: { of: 'start', isJump: false } };

export type Happened = { kind: 'press' } | { kind: 'jump'; step: Step } | { kind: 'by-itself'; moment: Moment };

export function play(before: Played, happened: Happened): Played {
  if (happened.kind === 'jump') {
    const at = OPENS_AT[happened.step];
    return { at, by: 'jump', headline: { of: toldOf(at), isJump: (SAYS_ANEW_TO_A_JUMP as readonly Moment[]).includes(at) } };
  }
  // What comes by itself changes the line below alone: large words that move twice for one press are read by nobody.
  if (happened.kind === 'by-itself') return { ...before, at: happened.moment, by: 'by-itself' };
  const at = nextOf(before.at);
  return at === null ? before : { at, by: 'press', headline: { of: toldOf(at), isJump: false } };
}

export const pictureName = (form: Form, shows: Moment | Carried): string => `${form}-${shows}`;

/** How many presses ahead a picture is fetched. */
const AHEAD = 3;
/** The names of the pictures the next presses need, soonest first. */
export function picturesAhead(form: Form, at: Moment): string[] {
  const names = new Set<string>();
  let next = nextOf(at);
  for (let press = 0; next && press < AHEAD; press += 1) {
    names.add(pictureName(form, next));
    for (const { moment } of comesAfter(next)) names.add(pictureName(form, moment));
    if (next === 'branches') for (const name of carriedPictures(form)) names.add(name);
    next = nextOf(next);
  }
  return [...names];
}
export const PLATE = 'plate';
const carriedPictures = (form: Form): string[] => [...CARRIED.map((shows) => pictureName(form, shows)), PLATE];
