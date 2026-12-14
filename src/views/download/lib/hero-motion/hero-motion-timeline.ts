import { MOTION, MOTION_EASE } from '@/shared/motion/tokens';
import { SPRING, springEasing, springSettleMs } from '@/shared/motion/spring';

/** A rectangle in the capture's window pixels. */
export type WindowRect = { x: number; y: number; width: number; height: number };
export type WindowPoint = { x: number; y: number };

/**
 * What `pnpm gateway:capture --only=hero-window` measured on the two pictures, in window pixels:
 * the amber-ringed concepts and the hero's concept on the resting map, the camera step from the
 * resting map to the open one, the resting window's surfaces that stay put while the map moves
 * (`chrome`), and the open panel with its line that the code changed.
 */
export type HeroMotionFacts = {
  window: { width: number; height: number };
  stale: readonly WindowPoint[];
  target: WindowPoint;
  camera: { scale: number; x: number; y: number };
  panel: WindowRect;
  changed: WindowRect;
  chrome: readonly WindowRect[];
};

/** The whole play, a whole number of `--motion-base` steps; it ends on the frame the prerender shows. */
export const HERO_MOTION_DURATION_MS = Math.round(MOTION.base.duration * 1000 * 36);

/** The three things the play shows, in order, each with the part of it it owns. */
export const HERO_MOTION_STEPS = [
  { id: 'commit', fromMs: 0, toMs: 1300 },
  { id: 'marks', fromMs: 1300, toMs: 4300 },
  { id: 'open', fromMs: 4300, toMs: HERO_MOTION_DURATION_MS },
] as const;

export type HeroMotionLayer = 'veil' | 'map' | 'open' | 'panel' | 'changed' | 'pointer' | 'patch' | 'ripple' | 'step';
export type HeroMotionTrack = { layer: HeroMotionLayer; index?: number; keyframes: Keyframe[] };

const EASE = `cubic-bezier(${MOTION_EASE.join(', ')})`;
/** A figure set down: fast out, long settle (`--motion-ease-place`). */
const PLACE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const CAMERA_EASE = springEasing(SPRING.canvas);
const CAMERA_MS = springSettleMs(SPRING.canvas);
const SURFACE_EASE = springEasing(SPRING.surface);
const SURFACE_MS = springSettleMs(SPRING.surface);

const CAMERA_START_MS = 4350;
/** The open map fades in once the camera has all but arrived, so the two maps never show apart. */
const OPEN_FADE_MS = CAMERA_START_MS + Math.round(CAMERA_MS * 0.85);

/** When each beat starts, in ms from the play's start. */
const BEAT = {
  veilIn: 200,
  patchStart: 1300,
  patchStaggerMs: 90,
  patchMs: MOTION.slow.duration * 1000,
  rippleMs: 1100,
  veilLift: 3000,
  pointerIn: 3400,
  pointerArrive: 4050,
  press: 4100,
  camera: CAMERA_START_MS,
  openFade: OPEN_FADE_MS,
  openFadeMs: MOTION.slow.duration * 1000,
  panel: OPEN_FADE_MS + 120,
  changed: OPEN_FADE_MS + 120 + SURFACE_MS,
} as const;

/** A keyframe at `ms` into the play; `easing` shapes the segment that leaves it. */
function at(ms: number, props: Keyframe, easing: string = EASE): Keyframe {
  return { ...props, offset: Math.min(Math.max(ms / HERO_MOTION_DURATION_MS, 0), 1), easing };
}

/** A track from its first frame to `end`, held to the play's end so every layer finishes together. */
function track(start: Keyframe, frames: Keyframe[], end: Keyframe): Keyframe[] {
  return [at(0, start), ...frames, at(HERO_MOTION_DURATION_MS, end)];
}

const percent = (value: number, whole: number) => `${(value / whole) * 100}%`;

/** The camera step as a transform on the resting map's picture, whose origin is its top left. */
export function cameraTransform(facts: HeroMotionFacts): string {
  const { camera, window } = facts;
  return `translate(${percent(camera.x, window.width)}, ${percent(camera.y, window.height)}) scale(${camera.scale})`;
}

/**
 * What each layer shows when nothing plays: the open map with its changed line outlined. Reduced
 * motion, a page without scripts and the play's last frame show it.
 */
export const HERO_MOTION_STILL: Record<HeroMotionLayer, Keyframe> = {
  veil: { opacity: 0 },
  map: { transform: 'translate(0%, 0%) scale(1)' },
  open: { opacity: 1 },
  panel: { opacity: 1, transform: 'translateX(0%)' },
  changed: { opacity: 1, transform: 'scale(1)' },
  pointer: { opacity: 0, transform: 'translate(0%, 0%) scale(1)' },
  patch: { opacity: 0, transform: 'scale(1)' },
  ripple: { opacity: 0, transform: 'scale(2.6)' },
  step: { transform: 'scaleX(1)' },
};

/**
 * What the play starts on, where it differs from the still: the resting map alone. A page that will
 * play shows it from its first paint (`gateway.css`), so nothing jumps when the play begins.
 */
export const HERO_MOTION_START: Partial<Record<HeroMotionLayer, Keyframe>> = {
  open: { opacity: 0 },
  panel: { opacity: 0, transform: 'translateX(2%)' },
  changed: { opacity: 0, transform: 'scale(1.04)' },
  ripple: { opacity: 0, transform: 'scale(0.6)' },
  step: { transform: 'scaleX(0)' },
};

/**
 * Every layer's keyframes over the play, opacity and transform only: a veil falls on the resting
 * map as the commit lands; each amber-ringed concept is set down through the veil with a ring going
 * out from it; the veil lifts on the whole map; the pointer presses the hero's concept; the map
 * takes the camera step the app took, under the window's surfaces that stay put, and the open map
 * fades in as it arrives; the panel arrives and its changed line is outlined. Every track starts
 * on `HERO_MOTION_START` where it names the layer and ends on `HERO_MOTION_STILL`.
 */
export function heroMotionTracks(facts: HeroMotionFacts): HeroMotionTrack[] {
  const S = HERO_MOTION_STILL;
  const START = HERO_MOTION_START;
  const identity = S.map.transform as string;
  const moved = cameraTransform(facts);
  const tracks: HeroMotionTrack[] = [
    {
      layer: 'open',
      keyframes: track(START.open as Keyframe, [
        at(BEAT.openFade, { opacity: 0 }),
        at(BEAT.openFade + BEAT.openFadeMs, S.open),
      ], S.open),
    },
    {
      layer: 'veil',
      keyframes: track(S.veil, [
        at(BEAT.veilIn, S.veil),
        at(BEAT.veilIn + 500, { opacity: 1 }),
        at(BEAT.veilLift, { opacity: 1 }),
        at(BEAT.veilLift + 500, { opacity: 0 }),
      ], S.veil),
    },
    {
      layer: 'map',
      keyframes: track(S.map, [
        at(BEAT.camera, { transform: identity }, CAMERA_EASE),
        at(BEAT.camera + CAMERA_MS, { transform: moved }),
        at(HERO_MOTION_DURATION_MS - 1, { transform: moved }),
      ], S.map),
    },
    {
      layer: 'panel',
      keyframes: track(START.panel as Keyframe, [
        at(BEAT.panel, START.panel as Keyframe, SURFACE_EASE),
        at(BEAT.panel + SURFACE_MS, S.panel),
      ], S.panel),
    },
    {
      layer: 'changed',
      keyframes: track(START.changed as Keyframe, [
        at(BEAT.changed, START.changed as Keyframe),
        at(BEAT.changed + 360, S.changed),
      ], S.changed),
    },
    {
      layer: 'pointer',
      keyframes: track(S.pointer, [
        at(BEAT.pointerIn, { opacity: 0, transform: 'translate(160%, 220%) scale(1)' }),
        at(BEAT.pointerIn + 200, { opacity: 1, transform: 'translate(120%, 165%) scale(1)' }),
        at(BEAT.pointerArrive, { opacity: 1, transform: 'translate(0%, 0%) scale(1)' }),
        at(BEAT.press + 60, { opacity: 1, transform: 'translate(0%, 0%) scale(0.86)' }),
        at(BEAT.press + 220, { opacity: 1, transform: 'translate(0%, 0%) scale(1)' }),
        at(BEAT.camera + 300, S.pointer),
      ], S.pointer),
    },
  ];

  facts.stale.forEach((_, index) => {
    const start = BEAT.patchStart + index * BEAT.patchStaggerMs;
    tracks.push({
      layer: 'patch',
      index,
      keyframes: track(S.patch, [
        at(start, { opacity: 0, transform: 'scale(1.5)' }, PLACE),
        at(start + BEAT.patchMs, { opacity: 1, transform: 'scale(1)' }),
        at(BEAT.veilLift + 500, { opacity: 1, transform: 'scale(1)' }),
        at(BEAT.veilLift + 520, S.patch),
      ], S.patch),
    });
    tracks.push({
      layer: 'ripple',
      index,
      keyframes: track(START.ripple as Keyframe, [
        at(start + 120, START.ripple as Keyframe, PLACE),
        at(start + 240, { opacity: 0.85, transform: 'scale(1)' }, PLACE),
        at(start + 120 + BEAT.rippleMs, S.ripple),
      ], S.ripple),
    });
  });

  HERO_MOTION_STEPS.forEach((step, index) => {
    tracks.push({
      layer: 'step',
      index,
      keyframes: track(START.step as Keyframe, [
        at(step.fromMs, START.step as Keyframe, 'linear'),
        at(step.toMs - 1, S.step),
      ], S.step),
    });
  });

  return tracks;
}

/** The ring patch's side as a share of the picture's width: a concept and its amber ring. */
export const PATCH_SHARE = 0.04;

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
 * The whole picture less the window's surfaces, as one even-odd polygon whose holes are joined to
 * its outline by edges walked there and back: the moving map then carries no copy of a surface
 * that stays put. Holes move with the picture, as the surfaces they hide were drawn on it.
 */
export function chromeHoles(facts: HeroMotionFacts): string {
  const { window } = facts;
  const point = (x: number, y: number) => `${percent(x, window.width)} ${percent(y, window.height)}`;
  const points = [point(0, 0), point(window.width, 0), point(window.width, window.height), point(0, window.height), point(0, 0)];
  for (const rect of facts.chrome) {
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    points.push(point(rect.x, rect.y), point(right, rect.y), point(right, bottom), point(rect.x, bottom), point(rect.x, rect.y), point(0, 0));
  }
  return `polygon(evenodd, ${points.join(', ')})`;
}

/** The panel's rectangle as a clip on the whole picture, so the open picture shows only its panel. */
export function panelClip(facts: HeroMotionFacts): string {
  return clipTo(facts, facts.panel, '1%');
}
