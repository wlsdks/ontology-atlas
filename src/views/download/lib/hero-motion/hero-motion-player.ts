import { HERO_MOTION_DURATION_MS, type HeroMotionTrack } from './hero-motion-timeline';

/** ready: waiting to be seen; done: the play has ended. */
export type HeroMotionState = 'ready' | 'running' | 'paused' | 'done';

export type HeroMotionPlayer = {
  /** Whether the play may run now: in view, in a visible tab, and not paused by the visitor. */
  setAllowed(allowed: boolean): void;
  /** Plays every layer from `timeMs`, on one clock. */
  playFrom(timeMs: number): void;
  cancel(): void;
};

/**
 * Plays the tracks once on the elements `layerOf` finds, every layer on one clock, so none drifts
 * from another: it starts the first time it is allowed, pauses when it is not, and ends once.
 * `onState` hears every change of state.
 */
export function createHeroMotionPlayer(
  tracks: readonly HeroMotionTrack[],
  layerOf: (track: HeroMotionTrack) => HTMLElement | null,
  onState: (state: HeroMotionState) => void,
): HeroMotionPlayer {
  const animations = tracks.flatMap((track) => {
    const element = layerOf(track);
    if (!element) return [];
    const animation = element.animate(track.keyframes, { duration: HERO_MOTION_DURATION_MS, fill: 'both' });
    animation.pause();
    return [animation];
  });
  let state: HeroMotionState = 'ready';
  let allowed = false;
  const become = (next: HeroMotionState) => {
    if (next === state) return;
    state = next;
    onState(next);
  };
  const run = (timeMs: number | null) => {
    const time = timeMs ?? Number(animations[0]?.currentTime ?? 0);
    for (const animation of animations) {
      animation.currentTime = time;
      animation.play();
    }
    become('running');
  };
  animations[0]?.addEventListener('finish', () => become('done'));
  onState(state);

  return {
    setAllowed(next) {
      allowed = next;
      if (state === 'done') return;
      if (allowed && state !== 'running') run(null);
      if (!allowed && state === 'running') {
        for (const animation of animations) animation.pause();
        become('paused');
      }
    },
    playFrom(timeMs) {
      run(timeMs);
      if (!allowed) {
        for (const animation of animations) animation.pause();
        become('paused');
      }
    },
    cancel() {
      for (const animation of animations) animation.cancel();
    },
  };
}
