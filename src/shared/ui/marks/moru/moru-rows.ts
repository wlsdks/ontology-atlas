/**
 * Native 128px rows Moru acts beside observed work, each a catalogue clip that
 * `pnpm brand:sprites` copies to `public/brand/mascot-<motion>-row-128.png`. Every row
 * starts and ends on the shared neutral pose except `code`, the laptop scene.
 */
export const WORK_ROW_FRAMES = {
  think: 24,
  pondering: 24,
  read: 24,
  search: 24,
  compare: 24,
  write: 24,
  code: 24,
} as const;
export type WorkMotion = keyof typeof WORK_ROW_FRAMES;

/** Play that claims no work, progress or meaning. */
export const PLAY_ROW_FRAMES = {
  'flipper-groove': 32,
} as const;
export type PlayMotion = keyof typeof PLAY_ROW_FRAMES;

/** Finishing gestures; each has the 24 cells the one-shot sprite keyframe steps through. */
export const CELEBRATION_MOTIONS = ['success'] as const;
export type CelebrationMotion = (typeof CELEBRATION_MOTIONS)[number];
