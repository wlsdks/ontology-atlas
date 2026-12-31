import { PICTURE } from './picture-places';

/** With more tickets a piece would be under 3 px wide. */
export const MOST_PIECES = 42;
const MOST_APART = 24;
const GAP = 2;
const THINNEST = 3;

export type TrackPieces =
  /** One piece a ticket; the last `changed` are those that also changed the other place. */
  | { kind: 'each'; gap: number; rest: number; changed: number }
  /** One piece for all that did, as wide as their share, after one for the others. */
  | { kind: 'share'; gap: number; rest: number; changedWidth: number };

export function trackPieces(changed: number, of: number): TrackPieces {
  if (of <= MOST_PIECES) return { kind: 'each', gap: of <= MOST_APART ? GAP : 1, rest: of - changed, changed };
  const room = PICTURE.trackWidth - GAP;
  const share = Math.round((room * changed) / of);
  return { kind: 'share', gap: GAP, rest: of - changed, changedWidth: changed === of ? PICTURE.trackWidth : Math.min(room - THINNEST, Math.max(THINNEST, share)) };
}
