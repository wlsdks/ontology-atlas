/** A ticket somebody took, as the picture places it. */
export interface PictureTicket {
  number: string;
  title: string;
  beganMs: number;
  /** Of one that goes on, the moment the picture was laid out. */
  endedMs: number;
  /** It says its state, and has the room for it. */
  isOpen: boolean;
  /** It left something for a person, which hangs under its paper. */
  hasTabs: boolean;
}

/** The later ticket replaced `lines` of what the earlier one added. */
export interface Join {
  later: PictureTicket;
  earlier: PictureTicket;
  lines: number;
}

export type TimeSpan = Pick<PictureTicket, 'beganMs' | 'endedMs'>;

export const ranAtOnce = (one: TimeSpan, other: TimeSpan): boolean => one.beganMs < other.endedMs && other.beganMs < one.endedMs;

/** The most that ran at one moment. O(n log n). */
export function mostAtOnce(spans: readonly TimeSpan[]): number {
  const turns = spans.flatMap(({ beganMs, endedMs }) => [{ atMs: beganMs, by: 1 }, { atMs: endedMs, by: -1 }]).sort((one, other) => one.atMs - other.atMs || one.by - other.by);
  let running = 0;
  let most = 0;
  for (const { by } of turns) {
    running += by;
    most = Math.max(most, running);
  }
  return most;
}

/** A join to a ticket that is not in the picture, by its number. */
export interface Beyond {
  ticket: PictureTicket;
  /** Under the later ticket, or over the earlier one. */
  side: 'out' | 'into';
  number: string;
  lines: number;
}

/** Of two numbers, the higher one first. */
export const byNewest = (one: string, other: string): number => other.localeCompare(one, 'en', { numeric: true });
