import type { CellRun, FigureCell } from './figure-clips';
import { DOZING, HELD_CELL } from './figure-clips';

export type RestMove = 'blink' | 'look' | 'tail' | 'doze' | 'wake';

const MINUTE_MS = 60_000;
const BLINK_AFTER_AT_LEAST_MS = 40_000;
const BLINK_AFTER_AT_MOST_MS = 90_000;
const LOOK_EVERY_MS = 10 * MINUTE_MS;
const DOZE_AFTER_MS = 5 * MINUTE_MS;

export const TYPING_PAUSE_MS = 10_000;
export const POINTER_PEACE_PX = 200;

export interface RestSoFar {
  restSince: number;
  lastLookAt: number;
  hasDozed: boolean;
  isDozing: boolean;
  lastLook: 'look' | 'tail';
}

export const restBegins = (nowMs: number): RestSoFar => ({ restSince: nowMs, lastLookAt: nowMs, hasDozed: false, isDozing: false, lastLook: 'tail' });

/**
 * His next small movement at rest and how long until then, for one timer at a time. A movement that
 * was due while he had to stay still comes after a blink's pause, never at once. `chance` is 0 to 1.
 * Constant time.
 */
export function nextRestMove(rest: RestSoFar, nowMs: number, chance: number): { move: RestMove; afterMs: number } {
  const blink = BLINK_AFTER_AT_LEAST_MS + chance * (BLINK_AFTER_AT_MOST_MS - BLINK_AFTER_AT_LEAST_MS);
  const until = (dueAt: number) => (dueAt > nowMs ? dueAt - nowMs : BLINK_AFTER_AT_LEAST_MS);
  const look = until(rest.lastLookAt + LOOK_EVERY_MS);
  if (rest.isDozing) return { move: 'wake', afterMs: look };
  const doze = rest.hasDozed ? Infinity : until(rest.restSince + DOZE_AFTER_MS);
  if (doze <= Math.min(look, blink)) return { move: 'doze', afterMs: doze };
  if (look <= blink) return { move: rest.lastLook === 'look' ? 'tail' : 'look', afterMs: look };
  return { move: 'blink', afterMs: blink };
}

export function afterRestMove(rest: RestSoFar, move: RestMove, nowMs: number): RestSoFar {
  switch (move) {
    case 'blink':
      return rest;
    case 'look':
    case 'tail':
      return { ...rest, lastLookAt: nowMs, lastLook: move };
    case 'wake':
      return { ...rest, lastLookAt: nowMs, isDozing: false };
    case 'doze':
      return { ...rest, hasDozed: true, isDozing: true };
  }
}

export const REST_RUN: Readonly<Record<RestMove, { runs: readonly CellRun[]; held: FigureCell }>> = {
  blink: { runs: [{ clip: 'blink', from: 1, to: 22 }], held: HELD_CELL.resting },
  look: { runs: [{ clip: 'monitor-read', from: 0, to: 23 }], held: HELD_CELL.resting },
  tail: { runs: [{ clip: 'tail', from: 1, to: 22 }], held: HELD_CELL.resting },
  doze: { runs: [{ clip: 'nod-off', from: 0, to: 11 }], held: DOZING },
  wake: { runs: [{ clip: 'nod-off', from: 27, to: 30 }, { clip: 'stretch', from: 1, to: 22 }], held: HELD_CELL.resting },
};
