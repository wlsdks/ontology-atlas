import { clamp } from '../../../../lib/scene/easing';
import { cameraOf, project, type Point, type Shot } from './camera';
import type { Place, ShopMap } from './places';

/** Where everything of the section stands, decided once for a stage, so nothing is measured while it plays. */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export const grown = ({ left, top, right, bottom }: Box, by: number): Box => ({ left: left - by, top: top - by, right: right + by, bottom: bottom + by });
export const meet = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
export const holds = ({ left, top, right, bottom }: Box, { x, y }: { x: number; y: number }): boolean => x > left && x < right && y > top && y < bottom;

/** A stage and whether its words stand over the map and its card under it, for want of room beside it. */
export interface Stage extends Size {
  readonly slim: boolean;
}

/** The same question the stylesheets ask, so a scroll bar's width cannot part the two. */
export const SLIM_QUERY = '(width < 87.5rem)';
/** The section's own line stands in this much of the stage's foot. */
const FOOT = 62;

/** The rings a mark is drawn with, in units of the map. */
export const RING = 17;
export const HALO = 26;
/** A line keeps this far from the middle of the part it leaves, and this far from the one it reaches. */
export const LEAVES_AT = 34;
export const ARRIVES_AT = 20;

const LOW = { turn: 0.66, flat: 0.417, depth: 0.652 } as const;
const ABOVE = { turn: 0, flat: 1, depth: 0.2385 } as const;

export interface Layout {
  readonly stage: Stage;
  /** Low beside the part two tasks changed, as the page's first screen leaves it, and then above the map. */
  readonly from: Shot;
  readonly to: Shot;
  /** The place of each domain in the last view, by its index. */
  readonly rest: ReadonlyMap<number, Point>;
  readonly card: { readonly left: number; readonly width: number; topOf(height: number): number };
}

/** `noteHeight` is the task's own card at the width `cardWidth` gives it. */
export function layOut(stage: Stage, words: Box, noteHeight: number, shop: ShopMap, changed: Place): Layout {
  const { width, height, slim } = stage;
  const cardWide = cardWidth(stage);
  const card = {
    width: cardWide,
    left: slim ? (width - cardWide) / 2 : width - margin(width) - cardWide,
    // Beside the map a card stands at the middle; under it, on the section's own line.
    topOf: (own: number) => (slim ? height - FOOT - own : (height - own) / 2),
  };
  const mapMiddle = (words.bottom + card.topOf(noteHeight)) / 2;
  const size = clamp(Math.min(width / 1728, height / 1085), 0.8, 1.15);
  const { x, y } = changed;
  const from: Shot = { x, y, ...LOW, scale: 1.27 * size, centreX: width * (slim ? 0.4 : 0.375), centreY: slim ? mapMiddle : height * 0.62 };
  const to: Shot = {
    x,
    y,
    ...ABOVE,
    // However little room the words leave, the map keeps a size it can be drawn at.
    scale: slim ? clamp((card.topOf(noteHeight) - words.bottom) / 860, 0.3, 0.86) : (height / 1085) * 1.12,
    centreX: width * (slim ? 0.42 : 0.41),
    centreY: slim ? mapMiddle : height * 0.545,
  };
  const camera = cameraOf(to);
  return { stage, from, to, card, rest: new Map(shop.domains.map((domain) => [domain.index, project(camera, domain.x, domain.y)!])) };
}

/** The section's side margin, as its words and its line have it. */
export const margin = (width: number): number => clamp(width * 0.024, 24, 52);
export const cardWidth = ({ width, slim }: Stage): number => (slim ? Math.min(1000, width - 48) : clamp(width * 0.25, 340, 440));

/** How far around a domain its concepts stand, in units of the map. */
const REACH = 95;
const REACH_SLIM = 60;

/** The domains that the card, the words or the stage's edge would cut: they fade out as the view rises. */
export function cutAt({ rest, stage, card }: Layout, cards: Size, words: Box, stays: ReadonlySet<number>): ReadonlySet<number> {
  const top = card.topOf(cards.height);
  const behind: Box = { left: card.left, top, right: card.left + card.width, bottom: top + cards.height };
  const out = new Set<number>();
  for (const [domain, { x, y, k }] of rest) {
    if (stays.has(domain)) continue;
    const reach = (stage.slim ? REACH_SLIM : REACH) * k;
    const past = x < reach || x > stage.width - reach || y < reach * 0.7 || y > stage.height - reach - 40;
    const own: Box = { left: x - HALO * k, top: y - HALO * k, right: x + HALO * k, bottom: y + HALO * k + 28 };
    if (past || meet(grown(behind, reach), { left: x, top: y, right: x, bottom: y }) || meet(grown(words, 20), own)) out.add(domain);
  }
  return out;
}

/**
 * How far a line to a part that is not drawn goes, 0..1 of its way, and whether it goes in under the
 * card, which names that part, or fades out before the stage's edge.
 */
export function wayOut(from: { x: number; y: number }, to: { x: number; y: number }, card: Box, stage: Size): { readonly share: number; readonly under: boolean } {
  const STEPS = 60;
  const seen: Box = { left: 0, top: 0, right: stage.width, bottom: stage.height };
  for (let step = 1; step <= STEPS; step += 1) {
    const share = step / STEPS;
    const at = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
    if (holds(grown(card, -4), at)) return { share, under: true };
    if (!holds(seen, at)) return { share, under: false };
  }
  return { share: 1, under: false };
}
