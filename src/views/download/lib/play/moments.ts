/** The moments of the story on the overview page: each is one picture of the app with one place to press. */
export const MOMENTS = [
  "start", "begins", "searches", "edits", "waits", "asks", "allowed", "finished", "report", "goesOn",
  "map", "payments", "branches", "conflict", "cancelled", "next", "accounts", "workAccount", "end",
] as const;
export type Moment = (typeof MOMENTS)[number];

/** What the window shows while a branch is carried onto main: it is lifted, then it is over main. */
export const CARRIED = ["lifted", "over"] as const;
export type Carried = (typeof CARRIED)[number];

/** The app's window, the same where the visitor's own window is low, and the app's parts laid out for a phone. */
export const FORMS = ["wide", "low", "phone"] as const;
export type Form = (typeof FORMS)[number];

/** Pixels of the picture at its own size. */
export type Box = readonly [x: number, y: number, width: number, height: number];
/** A place the light rests on, and how brightly where that is not fully. */
export interface Lit { box: Box; strength?: number }

export interface Place {
  /** What to press for the next moment; none where the app goes on by itself, or at the end. */
  press?: Box;
  /** Where the needle points, when that is not the corner of what is pressed. */
  point?: readonly [x: number, y: number];
  lit: readonly Lit[];
  /** The rows of the task list, so that one that changes its place can be seen to travel. */
  rows?: Readonly<Record<string, Box>>;
}

/** A picture kept as another one with one rectangle laid over it; without a box it is that other one. */
export interface PictureDifference { from: string; box?: Box }

/** What the capture measured on the running app, for one language and one form. */
export interface Places {
  size: readonly [width: number, height: number];
  moments: Readonly<Record<Moment, Place>>;
  /** What the rows of the list lie on. */
  listGround?: string;
  /** The pictures that are not kept whole, by name. */
  differs: Readonly<Record<string, PictureDifference>>;
  /** Parts of the app that have pictures of their own, and their sizes. */
  alone?: Readonly<Record<string, readonly [width: number, height: number]>>;
  carry: { row: Box; drop: Box; plate: readonly [width: number, height: number] };
}
