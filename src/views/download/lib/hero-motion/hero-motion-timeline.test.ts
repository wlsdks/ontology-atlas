import { describe, expect, it } from 'vitest';
import { MOTION } from '@/shared/motion/tokens';
import {
  cameraTransform,
  clipWithout,
  HERO_MOTION_DURATION_MS,
  HERO_MOTION_STEPS,
  heroMotionStart,
  heroMotionStill,
  heroMotionTracks,
  patchPicture,
  type HeroMotionFacts,
  type HeroMotionTrack,
} from './hero-motion-timeline';

const FACTS: HeroMotionFacts = {
  window: { width: 1240, height: 664 },
  stale: [
    { x: 666, y: 488 },
    { x: 837, y: 318 },
    { x: 629, y: 578 },
  ],
  target: { x: 642, y: 151 },
  camera: { scale: 1.073, x: -248, y: 50.9 },
  panel: { x: 862, y: 26, width: 352, height: 488 },
  changed: { x: 890, y: 190, width: 300, height: 40 },
  chrome: [{ x: 0, y: 0, width: 64, height: 664 }],
  restChrome: [
    { x: 114, y: 24, width: 742, height: 36 },
    { x: 88, y: 590, width: 596, height: 50 },
  ],
};

const COMPOSITOR = new Set(['opacity', 'transform', 'offset', 'easing']);
const bare = (frame: Keyframe | undefined) => ({ ...frame, offset: undefined, easing: undefined });
const name = (track: HeroMotionTrack) => `${track.layer}${track.index ?? ''}`;
const msOf = (frame: Keyframe) => (frame.offset as number) * HERO_MOTION_DURATION_MS;
/** When a layer first leaves its start frame's value of `key`. */
/** When the camera leaves the resting frame: the map's first transform keyframe after the start. */
const cameraStartMs = (tracks: HeroMotionTrack[]) =>
  msOf(tracks.find((track) => track.layer === 'map')!.keyframes.find((frame) => frame.transform !== undefined && frame.offset !== 0)!);
const firstChangeMs = (track: HeroMotionTrack, key: 'opacity' | 'transform') => {
  const first = track.keyframes[0]![key];
  const change = track.keyframes.find((frame) => frame[key] !== undefined && frame[key] !== first);
  return change ? msOf(change) : Infinity;
};

describe('hero motion timeline', () => {
  const tracks = heroMotionTracks(FACTS);
  const one = (layer: HeroMotionTrack['layer']) => tracks.find((track) => track.layer === layer)!;

  it('ends every layer on the still frame the prerender and reduced motion show', () => {
    for (const track of tracks) expect(bare(track.keyframes.at(-1)), name(track)).toEqual(bare(heroMotionStill(track.layer, track.index)));
  });

  it('starts every layer on the frame a page that will play paints first', () => {
    for (const track of tracks) expect(bare(track.keyframes[0]), name(track)).toEqual(bare(heroMotionStart(track.layer)));
  });

  it('finishes every beat before the play ends, so none is cut short', () => {
    for (const track of tracks) expect(track.keyframes.at(-2)!.offset as number, name(track)).toBeLessThan(1);
  });

  it('keeps every track in time order and animates only opacity and transform', () => {
    for (const track of tracks) {
      const offsets = track.keyframes.map((frame) => frame.offset as number);
      expect(offsets[0]).toBe(0);
      expect(offsets.at(-1)).toBe(1);
      for (let index = 1; index < offsets.length; index += 1) expect(offsets[index], name(track)).toBeGreaterThanOrEqual(offsets[index - 1]!);
      for (const frame of track.keyframes) for (const key of Object.keys(frame)) expect(COMPOSITOR.has(key), key).toBe(true);
    }
  });

  it('sets down one patch per ringed concept, the pressed one last, before the veil lifts', () => {
    const patches = tracks.filter((track) => track.layer === 'patch');
    expect(patches).toHaveLength(FACTS.stale.length);
    const landings = patches.map((track) => msOf(track.keyframes.find((frame) => frame.opacity === 1)!));
    for (let index = 1; index < landings.length; index += 1) expect(landings[index]).toBeGreaterThan(landings[index - 1]!);
    const veilLiftMs = msOf(one('veil').keyframes.findLast((frame) => frame.opacity === 1)!);
    expect(veilLiftMs - landings.at(-1)!).toBeGreaterThanOrEqual(150);
  });

  it('fades each surface only the resting map draws as the camera starts, and fills one bar per step', () => {
    expect(tracks.filter((track) => track.layer === 'restChrome')).toHaveLength(FACTS.restChrome.length);
    expect(tracks.filter((track) => track.layer === 'step')).toHaveLength(HERO_MOTION_STEPS.length);
    expect(HERO_MOTION_STEPS.at(-1)!.toMs).toBe(HERO_MOTION_DURATION_MS);
    const cameraMs = cameraStartMs(tracks);
    for (const track of tracks.filter((each) => each.layer === 'restChrome')) expect(firstChangeMs(track, 'opacity')).toBeGreaterThanOrEqual(cameraMs);
  });

  it('answers the press with the camera within one fast step', () => {
    const pointer = one('pointer');
    const pressMs = msOf(pointer.keyframes.find((frame) => typeof frame.transform === 'string' && frame.transform.includes('scale(0.86)'))!);
    const cameraMs = cameraStartMs(tracks);
    expect(cameraMs).toBeGreaterThanOrEqual(pressMs - 60);
    expect(cameraMs - (pressMs - 60)).toBeLessThanOrEqual(MOTION.fast.duration * 1000);
  });

  it('moves the resting map by the measured camera step and dims it before the open map shows', () => {
    const map = one('map');
    expect(map.keyframes.some((frame) => frame.transform === cameraTransform(FACTS))).toBe(true);
    expect(cameraTransform(FACTS)).toBe('translate(-20%, 7.665662650602409%) scale(1.073)');
    expect(map.keyframes.some((frame) => frame.opacity === 0.35)).toBe(true);
    expect(firstChangeMs(one('open'), 'opacity')).toBeGreaterThan(firstChangeMs(map, 'opacity'));
  });

  it('places the picture inside a patch so the patch shows what lies under it', () => {
    // A 27.28px patch centred on (666, 488): the picture starts 652.36px left of the patch's left edge.
    const place = patchPicture(FACTS, FACTS.stale[0]!);
    expect(parseFloat(place.left)).toBeCloseTo((-652.36 / 27.28) * 100, 3);
    expect(parseFloat(place.width)).toBeCloseTo(100 / 0.022, 3);
  });

  it('cuts each rectangle out of the whole picture, returning to the outline after each', () => {
    const clip = clipWithout(FACTS, [...FACTS.chrome, ...FACTS.restChrome]);
    expect(clip.startsWith('polygon(evenodd, ')).toBe(true);
    // The outline's five corners, then six points per rectangle: four corners, its first again, the origin.
    expect(clip.split(',').length - 1).toBe(5 + 6 * 3);
  });
});
