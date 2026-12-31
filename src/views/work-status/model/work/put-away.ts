const MINUTE_MS = 60_000;

/** How long after its end a task goes into the line of its project; `never` leaves every row in full. */
export const PUT_AWAY_AFTER_MS = { '30m': 30 * MINUTE_MS, '1h': 60 * MINUTE_MS, '3h': 180 * MINUTE_MS, '1d': 1440 * MINUTE_MS, never: Infinity } as const;
export type PutAwayAfter = keyof typeof PUT_AWAY_AFTER_MS;

/** A task whose agent is gone or idle, and in which nothing runs. */
export interface TaskRest {
  /** Of its last turn; `null` where nobody saw it. */
  endedAtMs: number | null;
  /** Nobody looked at what came of it. */
  isUnread: boolean;
  /** Its last turn failed, which its row says also once somebody looked. */
  failed: boolean;
  /** It failed or was cut off, and nobody looked at that. */
  wentWrong: boolean;
}

/** When the list first showed an end with the window in front. */
export interface Sight {
  endedAtMs: number | null;
  atMs: number;
}
export type Sights = ReadonlyMap<string, Sight>;

/** An end nobody looked at, or at a time nobody knows, counts from when the list showed it. */
const countsFromSight = ({ isUnread, endedAtMs }: TaskRest): boolean => isUnread || endedAtMs === null;

/** A sight tells of the end it saw and of none that came later. */
const isOfThisEnd = (sight: Sight | undefined, { endedAtMs }: TaskRest): sight is Sight => sight !== undefined && (endedAtMs === null || (sight.endedAtMs !== null && sight.endedAtMs >= endedAtMs));

export function isPutAway(rest: TaskRest, { afterMs, sight, nowMs }: { afterMs: number; sight: Sight | undefined; nowMs: number }): boolean {
  if (rest.wentWrong) return false;
  const sinceMs = !countsFromSight(rest) ? rest.endedAtMs : isOfThisEnd(sight, rest) ? sight.atMs : null;
  return sinceMs !== null && nowMs - sinceMs >= afterMs;
}

/** `sights` with every end seen now for the first time; the same map where there is none. O(rests). */
export function withSights(sights: Sights, rests: ReadonlyMap<string, TaskRest>, nowMs: number): Sights {
  const fresh = [...rests].filter(([key, rest]) => countsFromSight(rest) && !isOfThisEnd(sights.get(key), rest));
  return fresh.length === 0 ? sights : new Map([...sights, ...fresh.map(([key, { endedAtMs }]) => [key, { endedAtMs, atMs: nowMs }] as const)]);
}

/** The newest end first; one at a time nobody saw stands last. */
export const newestEndFirst = (a: Pick<TaskRest, 'endedAtMs'>, b: Pick<TaskRest, 'endedAtMs'>): number => (b.endedAtMs ?? -Infinity) - (a.endedAtMs ?? -Infinity) || 0;
