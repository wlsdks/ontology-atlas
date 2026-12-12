import { describe, expect, it } from 'vitest';

import { MOTION } from '@/shared/motion/tokens';

import { createDoorSequence, doorBeats, doorEnd, doorMotionFor, doorTracks, type MotionSteps, pieceBackground } from './door-motion';

const STEPS: MotionSteps = {
  fast: MOTION.fast.duration * 1000,
  base: MOTION.base.duration * 1000,
  settle: MOTION.settle.duration * 1000,
  slow: MOTION.slow.duration * 1000,
  choreography: MOTION.choreography.duration * 1000,
  ease: 'ease',
  place: 'ease',
};
/** WCAG 2.2.2: motion that starts by itself and ends within five seconds needs no pause. */
const NO_PAUSE_NEEDED_MS = 5000;

describe('the doors\' playback', () => {
  it('has pieces for every door picture a page shows', () => {
    for (const locale of ['en', 'ko', 'ja', 'zh']) {
      expect(doorMotionFor('code', locale), locale).not.toBeNull();
      expect(doorMotionFor('fde', locale), locale).not.toBeNull();
    }
  });

  it('settles both doors, the second playing after the first, within five seconds', () => {
    const code = doorEnd(doorTracks(doorMotionFor('code', 'en')!, STEPS));
    const fde = doorBeats(STEPS).fdeOffset + doorEnd(doorTracks(doorMotionFor('fde', 'en')!, STEPS));
    expect(fde).toBeGreaterThan(code);
    expect(fde).toBeLessThan(NO_PAUSE_NEEDED_MS);
  });

  it('holds the before picture until the app answers, then shows the change', () => {
    const tracks = doorTracks(doorMotionFor('fde', 'en')!, STEPS);
    const before = tracks.find((track) => track.target === 'before')!;
    expect(before.duration).toBe(doorBeats(STEPS).event);
    expect(tracks.every((track) => track.target === 'cue' || track.target === 'before' || track.delay + track.duration >= doorBeats(STEPS).event)).toBe(true);
  });

  it('starts FDE its offset after Codebase, or at once when Codebase started long before', () => {
    const sequence = createDoorSequence();
    expect(sequence.delayFor('code', 1000, STEPS)).toBe(0);
    expect(sequence.delayFor('fde', 1000, STEPS)).toBe(doorBeats(STEPS).fdeOffset);
    expect(sequence.delayFor('fde', 1000 + 10_000, STEPS)).toBe(0);
  });

  it('shows a piece\'s own rect of the 630×489 picture', () => {
    expect(pieceBackground({ x: 0, y: 0, w: 315, h: 489 }, 'a.webp')).toMatchObject({ backgroundSize: '200% 100%', backgroundPosition: '0% 0%' });
    expect(pieceBackground({ x: 315, y: 0, w: 315, h: 489 }, 'a.webp')).toMatchObject({ backgroundPosition: '100% 0%' });
  });
});
