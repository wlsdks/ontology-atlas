import { MOTION } from '@/shared/motion/tokens';

import { cellDurations, type CellRun } from '../model/figure-clips';

/** He gets up from his slide on the spot, inside the time a rare entrance may take. */
export const SLIDE_LANDING: CellRun = { clip: 'glide', from: 18, to: 20 };
export const SLIDE_RUN: CellRun = { clip: 'glide', from: 3, to: 16 };

const landingMs = cellDurations(SLIDE_LANDING.clip).slice(SLIDE_LANDING.from, SLIDE_LANDING.to + 1).reduce((sum, ms) => sum + ms, 0);

export const LEDGE_SLIDE_MS = MOTION.choreography.duration * 1000 - landingMs;

/** Slows evenly to a stop: `1 - (1 - t)²` as a curve. */
export const SLIDE_CURVE = 'cubic-bezier(0.3333, 0.6667, 0.6667, 1)';

/** How long into the slide he is over `share` of the way. */
export const slideMsAt = (share: number): number => LEDGE_SLIDE_MS * (1 - Math.sqrt(1 - Math.min(1, Math.max(0, share))));

const WALK_FROM_MS = 180;
const WALK_MS_PER_PX = 0.75;
const WALK_AT_MOST_MS = 1000;

/** A far week is walked to faster than a near one, and none keeps a person waiting. */
export const walkMs = (px: number): number => Math.min(WALK_AT_MOST_MS, WALK_FROM_MS + Math.abs(px) * WALK_MS_PER_PX);
