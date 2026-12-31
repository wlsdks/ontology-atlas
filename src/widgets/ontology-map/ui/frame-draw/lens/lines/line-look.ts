import { MS, send, still, valueOf, type Tween } from "../../../../flat-graph/agent/tween";
import { CHOSEN_LINE_PX, HEAD_PX, HOVER_GAIN_PX, LINE_PX, WEAK_LINE_PX } from "./line-values";

/** How far a line is chosen, resting behind another, and under the pointer, each 0 to 1 on its way. */
export interface LineLook {
  chosen: Tween;
  resting: Tween;
  hovered: Tween;
}

/** A line as a frame draws it. */
export interface DrawnLook {
  width: number;
  headLength: number;
  headHalf: number;
  /** The share of the ink over the ground: a resting line stays opaque. */
  ink: number;
  /** How far its number is filled with the ink. */
  fill: number;
}

export interface LineState {
  isChosen: boolean;
  isResting: boolean;
  isHovered: boolean;
}

export const stillLook = (): LineLook => ({ chosen: still(0), resting: still(0), hovered: still(0) });

/**
 * What a line shows: a chosen line outranks the concept under the pointer, whose own lines stay full
 * while the others rest.
 */
export function lineState({ key, stands, chosen, pointed, underPointer }: {
  key: string;
  stands: readonly string[];
  chosen: string | null;
  pointed: string | null;
  underPointer: string | null;
}): LineState {
  const isResting = chosen !== null ? key !== chosen : pointed !== null && !stands.includes(pointed);
  return { isChosen: key === chosen, isResting, isHovered: key === underPointer };
}

/** Sends the look toward `state` and reads where it is at `now`. */
export function stepLook(look: LineLook, state: LineState, { isWeak, restInk, now, reducedMotion }: { isWeak: boolean; restInk: number; now: number; reducedMotion: boolean }): DrawnLook {
  const ms = reducedMotion ? 0 : MS.fast;
  send(look.chosen, state.isChosen ? 1 : 0, now, ms);
  send(look.resting, state.isResting ? 1 : 0, now, ms);
  send(look.hovered, state.isHovered ? 1 : 0, now, ms);
  const chosen = valueOf(look.chosen, now);
  const base = isWeak ? WEAK_LINE_PX : LINE_PX;
  const width = base + (CHOSEN_LINE_PX - base) * chosen;
  // The head grows two for each px of width, so a hover, which widens the line alone, is left out of it.
  const headLength = HEAD_PX + (width - LINE_PX) * 2;
  return {
    width: width + HOVER_GAIN_PX * valueOf(look.hovered, now), headLength, headHalf: headLength / 2,
    ink: 1 - (1 - restInk) * valueOf(look.resting, now), fill: chosen,
  };
}

/** The look of a stub several lines share: the brightest and widest of them. */
export function strongestLook(looks: readonly DrawnLook[]): DrawnLook {
  return looks.reduce((a, b) => ({
    width: Math.max(a.width, b.width), headLength: Math.max(a.headLength, b.headLength), headHalf: Math.max(a.headHalf, b.headHalf),
    ink: Math.max(a.ink, b.ink), fill: Math.max(a.fill, b.fill),
  }));
}
