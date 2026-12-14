import { describe, expect, it } from 'vitest';
import {
  cameraTransform,
  chromeHoles,
  HERO_MOTION_DURATION_MS,
  HERO_MOTION_START,
  HERO_MOTION_STEPS,
  HERO_MOTION_STILL,
  heroMotionTracks,
  panelClip,
  patchPicture,
  type HeroMotionFacts,
} from './hero-motion-timeline';

const FACTS: HeroMotionFacts = {
  window: { width: 1240, height: 720 },
  stale: [
    { x: 666, y: 488 },
    { x: 837, y: 318 },
    { x: 629, y: 578 },
  ],
  target: { x: 642, y: 151 },
  camera: { scale: 1.073, x: -248, y: 50.9 },
  panel: { x: 862, y: 26, width: 352, height: 488 },
  changed: { x: 890, y: 190, width: 300, height: 40 },
  chrome: [{ x: 0, y: 0, width: 64, height: 720 }],
};

const COMPOSITOR = new Set(['opacity', 'transform', 'offset', 'easing']);
const bare = (frame: Keyframe | undefined) => ({ ...frame, offset: undefined, easing: undefined });

describe('hero motion timeline', () => {
  const tracks = heroMotionTracks(FACTS);

  it('ends every layer on the still frame the prerender and reduced motion show', () => {
    for (const track of tracks) expect(bare(track.keyframes.at(-1)), `${track.layer}${track.index ?? ''}`).toEqual(bare(HERO_MOTION_STILL[track.layer]));
  });

  it('starts every layer on the frame a page that will play paints first', () => {
    for (const track of tracks) {
      const start = HERO_MOTION_START[track.layer] ?? HERO_MOTION_STILL[track.layer];
      expect(bare(track.keyframes[0]), `${track.layer}${track.index ?? ''}`).toEqual(bare(start));
    }
  });

  it('finishes every beat before the play ends, so none is cut short', () => {
    for (const track of tracks) expect(track.keyframes.at(-2)!.offset as number, `${track.layer}${track.index ?? ''}`).toBeLessThan(1);
  });

  it('keeps every track in time order and animates only opacity and transform', () => {
    for (const track of tracks) {
      const offsets = track.keyframes.map((frame) => frame.offset as number);
      expect(offsets[0]).toBe(0);
      expect(offsets.at(-1)).toBe(1);
      for (let index = 1; index < offsets.length; index += 1) expect(offsets[index]).toBeGreaterThanOrEqual(offsets[index - 1]!);
      for (const frame of track.keyframes) for (const key of Object.keys(frame)) expect(COMPOSITOR.has(key), key).toBe(true);
    }
  });

  it('sets down one patch and one ring per amber-ringed concept and fills one bar per step', () => {
    expect(tracks.filter((track) => track.layer === 'patch')).toHaveLength(FACTS.stale.length);
    expect(tracks.filter((track) => track.layer === 'ripple')).toHaveLength(FACTS.stale.length);
    expect(tracks.filter((track) => track.layer === 'step')).toHaveLength(HERO_MOTION_STEPS.length);
    expect(HERO_MOTION_STEPS.at(-1)!.toMs).toBe(HERO_MOTION_DURATION_MS);
  });

  it('moves the resting map by the measured camera step', () => {
    const map = tracks.find((track) => track.layer === 'map')!;
    expect(map.keyframes.some((frame) => frame.transform === cameraTransform(FACTS))).toBe(true);
    expect(cameraTransform(FACTS)).toBe('translate(-20%, 7.069444444444445%) scale(1.073)');
  });

  it('places the picture inside a patch so the patch shows what lies under it', () => {
    // A 49.6px patch centred on (666, 488): the picture starts 641.2px left of the patch's left edge.
    const place = patchPicture(FACTS, FACTS.stale[0]!);
    expect(parseFloat(place.left)).toBeCloseTo((-641.2 / 49.6) * 100, 3);
    expect(place.width).toBe('2500%');
    expect(panelClip(FACTS)).toMatch(/^inset\(3\.6\d*% /);
  });

  it('cuts each surface that stays put out of the moving map, returning to the outline after each', () => {
    const holes = chromeHoles({ ...FACTS, chrome: [{ x: 0, y: 0, width: 64, height: 720 }, { x: 114, y: 24, width: 742, height: 36 }] });
    expect(holes.startsWith('polygon(evenodd, ')).toBe(true);
    // The outline's five corners, then six points per surface: four corners, its first again, the origin.
    expect(holes.split(',').length - 1).toBe(5 + 6 * 2);
  });
});
