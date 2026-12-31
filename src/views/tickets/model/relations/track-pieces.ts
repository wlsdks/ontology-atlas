import { PICTURE } from './picture-places';

/** With more tickets a piece would be under 3 px wide. */
export const MOST_PIECES = 42;
const MOST_APART = 24;
const GAP = 2;
const THINNEST = 3;

export type TrackPieces =
  /** One piece a ticket; the last `changed` are those that also changed the other place. */
  | { kind: 'each'; gap: number; rest: number; changed: number }
  /** One unbroken bar, of which the end is the share of those that did: a gap would make it two tickets. */
  | { kind: 'share'; gap: 0; rest: number; changedWidth: number };

export function trackPieces(changed: number, of: number): TrackPieces {
  if (of <= MOST_PIECES) return { kind: 'each', gap: of <= MOST_APART ? GAP : 1, rest: of - changed, changed };
  const share = Math.round((PICTURE.trackWidth * changed) / of);
  return { kind: 'share', gap: 0, rest: of - changed, changedWidth: changed === of ? PICTURE.trackWidth : Math.min(PICTURE.trackWidth - THINNEST, Math.max(THINNEST, share)) };
}
