import { MOTION, MOTION_EASE } from '@/shared/motion/tokens';
import { SPRING, springEasing, springSettleMs } from '@/shared/motion/spring';

/** A rectangle in the capture's window pixels. */
export type WindowRect = { x: number; y: number; width: number; height: number };
export type WindowPoint = { x: number; y: number };

/**
 * What `pnpm gateway:capture --only=hero-window` measured on the two pictures, in window pixels:
 * the concepts the resting map draws an amber ring round, in the order the play sets them down
 * with the pressed one last; the pressed concept; the camera step from the resting map to the open
 * one; the surfaces both pictures draw in one place (`chrome`) and those only the resting map draws
 * (`restChrome`); and the open panel with its line that the code changed.
 */
export type HeroMotionFacts = {
  window: { width: number; height: number };
  stale: readonly WindowPoint[];
  target: WindowPoint;
  camera: { scale: number; x: number; y: number };
  panel: WindowRect;
  changed: WindowRect;
  chrome: readonly WindowRect[];
  restChrome: readonly WindowRect[];
};

/** The whole play, a whole number of `--motion-base` steps; it ends on the still frame. */
export const HERO_MOTION_DURATION_MS = Math.round(MOTION.base.duration * 1000 * 36);

const EASE = `cubic-bezier(${MOTION_EASE.join(', ')})`;
/** A figure set down: fast out, long settle (`--motion-ease-place`). */
const PLACE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const CAMERA_EASE = springEasing(SPRING.canvas);
const CAMERA_MS = springSettleMs(SPRING.canvas);
const SURFACE_EASE = springEasing(SPRING.surface);
const SURFACE_MS = springSettleMs(SPRING.surface);
const BASE_MS = MOTION.base.duration * 1000;
const SLOW_MS = MOTION.slow.duration * 1000;

const PRESS_MS = 4100;
/** The camera answers the press within `--motion-fast`, as one input reads as one event. */
const CAMERA_START_MS = PRESS_MS + 60;
/** The open map fades in once the camera has all but arrived, so the two maps never show apart. */
const OPEN_FADE_MS = CAMERA_START_MS + Math.round(CAMERA_MS * 0.85);
const PANEL_MS = OPEN_FADE_MS + 120;
const CHANGED_MS = PANEL_MS + SURFACE_MS;

/** When each beat starts, in ms from the play's start. */
const BEAT = {
  veilIn: 200,
  patchStart: 800,
  /** The last ring lands at least this long before the veil lifts. */
  patchClearMs: 150,
  patchMaxStaggerMs: 160,
  veilLift: 3000,
  pointerIn: 3400,
  pointerArrive: 4050,
  press: PRESS_MS,
  camera: CAMERA_START_MS,
  openFade: OPEN_FADE_MS,
  panel: PANEL_MS,
  changed: CHANGED_MS,
} as const;

/** The three things the play shows, in order, each with the part of it it owns. */
export const HERO_MOTION_STEPS = [
  { id: 'marks', fromMs: 0, toMs: BEAT.veilLift + 500 },
  { id: 'open', fromMs: BEAT.veilLift + 500, toMs: BEAT.changed },
  { id: 'changed', fromMs: BEAT.changed, toMs: HERO_MOTION_DURATION_MS },
] as const;

export type HeroMotionLayer = 'veil' | 'map' | 'restChrome' | 'open' | 'panel' | 'changed' | 'pointer' | 'patch' | 'step';
export type HeroMotionTrack = { layer: HeroMotionLayer; index?: number; keyframes: Keyframe[] };

/** A keyframe at `ms` into the play; `easing` shapes the segment that leaves it. */
function at(ms: number, props: Keyframe, easing: string = EASE): Keyframe {
  return { ...props, offset: Math.min(Math.max(ms / HERO_MOTION_DURATION_MS, 0), 1), easing };
}

/** A track from its first frame to `end`, held to the play's end so every layer finishes together. */
function track(start: Keyframe, frames: Keyframe[], end: Keyframe): Keyframe[] {
  return [at(0, start), ...frames, at(HERO_MOTION_DURATION_MS, end)];
}

/** Keyframes sorted by offset, the order WAAPI requires. */
function inOrder(frames: Keyframe[]): Keyframe[] {
  return [...frames].sort((a, b) => (a.offset as number) - (b.offset as number));
}

const percent = (value: number, whole: number) => `${(value / whole) * 100}%`;

/** The camera step as a transform on the resting map's picture, whose origin is its top left. */
export function cameraTransform(facts: HeroMotionFacts): string {
  const { camera, window } = facts;
  return `translate(${percent(camera.x, window.width)}, ${percent(camera.y, window.height)}) scale(${camera.scale})`;
}

const LAST_STEP = HERO_MOTION_STEPS.length - 1;

/**
 * What a layer shows when nothing plays: the open map with its changed line outlined, the last
 * step's bar filled. Reduced motion, a page without scripts and the play's last frame show it.
 */
export function heroMotionStill(layer: HeroMotionLayer, index = 0): Keyframe {
  switch (layer) {
    case 'veil':
    case 'restChrome':
    case 'pointer':
    case 'patch':
      return { opacity: 0, transform: 'translate(0%, 0%) scale(1)' };
    case 'map':
      return { opacity: 0, transform: 'translate(0%, 0%) scale(1)' };
    case 'open':
      return { opacity: 1 };
    case 'panel':
      return { opacity: 1, transform: 'translateX(0%)' };
    case 'changed':
      return { opacity: 1, transform: 'scale(1)' };
    case 'step':
      return { opacity: index === LAST_STEP ? 1 : 0, transform: 'scaleX(1)' };
  }
}

/**
 * What a layer shows when the play starts: the resting map alone, its surfaces whole and no bar
 * filled. A page that will play paints it from its first frame (`gateway.css`), so nothing jumps.
 */
export function heroMotionStart(layer: HeroMotionLayer): Keyframe {
  switch (layer) {
    case 'veil':
    case 'pointer':
    case 'patch':
      return { opacity: 0, transform: 'translate(0%, 0%) scale(1)' };
    case 'map':
    case 'restChrome':
      return { opacity: 1, transform: 'translate(0%, 0%) scale(1)' };
    case 'open':
      return { opacity: 0 };
    case 'panel':
      return { opacity: 0, transform: 'translateX(2%)' };
    case 'changed':
      return { opacity: 0, transform: 'scale(1.04)' };
    case 'step':
      return { opacity: 1, transform: 'scaleX(0)' };
  }
}

/** Where the pointer comes from, in its own widths: about 250px below right of the concept. */
const POINTER_FROM = 'translate(900%, 900%) scale(1)';
const POINTER_IN = 'translate(760%, 760%) scale(1)';
const IDENTITY = 'translate(0%, 0%) scale(1)';
const POINTER_HOME = IDENTITY;

/**
 * Every layer's keyframes over the play, opacity and transform only: a veil falls on the resting
 * map, under its own surfaces; each amber-ringed concept is set down through it, cluster by
 * cluster, the pressed one last; the veil lifts; the pointer comes from a distance and presses the
 * concept; the map takes the camera step the app took and dims as the app's focus dims it, the
 * surfaces only the resting map draws give way, and the open map fades in as the camera arrives;
 * the panel arrives and its changed line is outlined. Each step's bar fills while its step plays.
 */
export function heroMotionTracks(facts: HeroMotionFacts): HeroMotionTrack[] {
  const still = heroMotionStill;
  const start = heroMotionStart;
  const moved = cameraTransform(facts);
  const settled = BEAT.camera + CAMERA_MS;
  const tracks: HeroMotionTrack[] = [
    {
      layer: 'veil',
      keyframes: track(start('veil'), [
        at(BEAT.veilIn, { opacity: 0 }),
        at(BEAT.veilIn + 400, { opacity: 1 }),
        at(BEAT.veilLift, { opacity: 1 }),
        at(BEAT.veilLift + 500, { opacity: 0 }),
      ], still('veil')),
    },
    {
      layer: 'map',
      // Opacity and transform keyframes interleave; each property eases between its own keyframes.
      keyframes: track(start('map'), inOrder([
        at(BEAT.camera, { opacity: 1, transform: IDENTITY }, CAMERA_EASE),
        // Dims through the camera step and meets the open map's fade, so the window never sits dark.
        at(BEAT.openFade, { opacity: 0.35 }),
        at(settled, { transform: moved }),
        at(BEAT.openFade + SLOW_MS, { opacity: 0 }),
        at(HERO_MOTION_DURATION_MS - 1, { opacity: 0, transform: moved }),
      ]), still('map')),
    },
    {
      layer: 'open',
      keyframes: track(start('open'), [at(BEAT.openFade, { opacity: 0 }), at(BEAT.openFade + SLOW_MS, still('open'))], still('open')),
    },
    {
      layer: 'panel',
      keyframes: track(start('panel'), [at(BEAT.panel, start('panel'), SURFACE_EASE), at(BEAT.panel + SURFACE_MS, still('panel'))], still('panel')),
    },
    {
      layer: 'changed',
      keyframes: track(start('changed'), [at(BEAT.changed, start('changed')), at(BEAT.changed + SLOW_MS, still('changed'))], still('changed')),
    },
    {
      layer: 'pointer',
      keyframes: track(start('pointer'), [
        at(BEAT.pointerIn, { opacity: 0, transform: POINTER_FROM }, 'linear'),
        at(BEAT.pointerIn + 160, { opacity: 1, transform: POINTER_IN }),
        at(BEAT.pointerArrive, { opacity: 1, transform: POINTER_HOME }),
        at(BEAT.press + 60, { opacity: 1, transform: 'translate(0%, 0%) scale(0.86)' }),
        at(BEAT.press + 220, { opacity: 1, transform: POINTER_HOME }),
        at(BEAT.camera + 300, still('pointer')),
      ], still('pointer')),
    },
  ];

  facts.restChrome.forEach((_, index) => {
    tracks.push({
      layer: 'restChrome',
      index,
      keyframes: track(start('restChrome'), [at(BEAT.camera, { opacity: 1 }), at(BEAT.camera + BASE_MS, { opacity: 0 })], still('restChrome')),
    });
  });

  const lastStartMs = BEAT.veilLift - BEAT.patchClearMs - SLOW_MS;
  const staggerMs = facts.stale.length > 1 ? Math.min(BEAT.patchMaxStaggerMs, (lastStartMs - BEAT.patchStart) / (facts.stale.length - 1)) : 0;
  facts.stale.forEach((_, index) => {
    const begin = BEAT.patchStart + index * staggerMs;
    tracks.push({
      layer: 'patch',
      index,
      keyframes: track(start('patch'), [
        at(begin, { opacity: 0, transform: 'translate(0%, 0%) scale(1.5)' }, PLACE),
        at(begin + SLOW_MS, { opacity: 1, transform: 'translate(0%, 0%) scale(1)' }),
        at(BEAT.veilLift + 500, { opacity: 1, transform: 'translate(0%, 0%) scale(1)' }),
        at(BEAT.veilLift + 520, still('patch')),
      ], still('patch')),
    });
  });

  HERO_MOTION_STEPS.forEach((step, index) => {
    const ends = index === LAST_STEP ? [] : [at(step.toMs + BASE_MS, still('step', index))];
    tracks.push({
      layer: 'step',
      index,
      keyframes: track(start('step'), [
        at(step.fromMs, start('step'), 'linear'),
        at(step.toMs - 1, { opacity: 1, transform: 'scaleX(1)' }),
        ...ends,
      ], still('step', index)),
    });
  });

  return tracks;
}

/** A ring patch's side as a share of the picture's width: a concept and its amber ring, no label. */
export const PATCH_SHARE = 0.022;

/** Where the resting map sits inside a round patch centred on `point`, so the patch shows exactly what lies under it. */
export function patchPicture(facts: HeroMotionFacts, point: WindowPoint): { left: string; top: string; width: string } {
  const side = facts.window.width * PATCH_SHARE;
  return {
    left: `${(-(point.x - side / 2) / side) * 100}%`,
    top: `${(-(point.y - side / 2) / side) * 100}%`,
    width: `${100 / PATCH_SHARE}%`,
  };
}

/** Where a window point sits in the picture, as percentages of its box. */
export function placeIn(facts: HeroMotionFacts, point: WindowPoint): { left: string; top: string } {
  return { left: percent(point.x, facts.window.width), top: percent(point.y, facts.window.height) };
}

/** A window rectangle as percentages of the picture's box. */
export function boxIn(facts: HeroMotionFacts, rect: WindowRect): { left: string; top: string; width: string; height: string } {
  return {
    left: percent(rect.x, facts.window.width),
    top: percent(rect.y, facts.window.height),
    width: percent(rect.width, facts.window.width),
    height: percent(rect.height, facts.window.height),
  };
}

/** A window rectangle as a clip on the whole picture, so a copy of the picture shows only it. */
export function clipTo(facts: HeroMotionFacts, rect: WindowRect, corner = '0%'): string {
  const { window } = facts;
  const top = percent(rect.y, window.height);
  const right = percent(window.width - rect.x - rect.width, window.width);
  const bottom = percent(window.height - rect.y - rect.height, window.height);
  const left = percent(rect.x, window.width);
  return `inset(${top} ${right} ${bottom} ${left} round ${corner})`;
}

/**
 * The whole picture less `rects`, as one even-odd polygon whose holes are joined to its outline by
 * edges walked there and back. Holes move with the picture, as what they hide was drawn on it.
 */
export function clipWithout(facts: HeroMotionFacts, rects: readonly WindowRect[]): string {
  const { window } = facts;
  const point = (x: number, y: number) => `${percent(x, window.width)} ${percent(y, window.height)}`;
  const points = [point(0, 0), point(window.width, 0), point(window.width, window.height), point(0, window.height), point(0, 0)];
  for (const rect of rects) {
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    points.push(point(rect.x, rect.y), point(right, rect.y), point(right, bottom), point(rect.x, bottom), point(rect.x, rect.y), point(0, 0));
  }
  return `polygon(evenodd, ${points.join(', ')})`;
}
