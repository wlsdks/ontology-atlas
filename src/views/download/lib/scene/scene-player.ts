import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { pointerAnswer } from './pointer-answer';
import type { Scene } from './scene';

/** `ready` waits or was stopped on the way, `resting` stands at its last frame. */
export type PlayState = 'ready' | 'playing' | 'resting';

export interface ScenePlayer {
  /** What the one control does: stop, go on, or play again from the start. */
  press(): void;
  /** Draws one instant and stays there. */
  hold(ms: number): void;
  redraw(): void;
  /** The pointer's place over the stage, or null when it leaves. Only a resting scene answers it. */
  point(place: { x: number; y: number } | null): void;
  destroy(): void;
}

export interface ScenePlayerOptions {
  /** The element whose place on the screen decides whether the play runs. */
  view: Element;
  onState(state: PlayState): void;
  /** Shows the last frame and never moves by itself: the visitor asked for less motion. */
  still: boolean;
}

/** A play begins once so much of its stage is seen, or so much of the screen is its stage. */
const BEGINS_FROM = 0.55;
const SHARES = [0, 0.2, 0.4, BEGINS_FROM, 0.7, 0.9];

/** A frame that comes late moves the play no further than two frames of a 60 Hz screen. */
const LONGEST_STEP_MS = 34;

/**
 * Plays a scene once when most of it is on the screen and rests on its last frame. Out of sight or in a hidden
 * tab it stops, and goes on by itself only if it had not been stopped by hand.
 */
export function playScene(scene: Scene, { view, onState, still }: ScenePlayerOptions): ScenePlayer {
  let at = 0;
  let last: number | null = null;
  let state: PlayState = 'ready';
  /** Whether the play goes on when it is seen: true until a hand stops it or it has ended. */
  let wanted = !still;
  let seen = false;
  const answer = pointerAnswer(scene.spring);

  const say = (next: PlayState) => {
    state = next;
    onState(next);
  };
  const frames = createFrameLoop((now) => {
    at = Math.min(scene.total, at + (last === null ? 0 : Math.min(LONGEST_STEP_MS, now - last)));
    last = now;
    scene.draw(at);
    if (at < scene.total) return true;
    wanted = false;
    say('resting');
    return false;
  });
  /** The answer to the pointer has its own frames, which end as soon as it has settled. */
  let answeredAt: number | null = null;
  const answers = createFrameLoop((now) => {
    const moving = answer.step(answeredAt === null ? 0 : Math.min(LONGEST_STEP_MS, now - answeredAt)) || answeredAt === null;
    answeredAt = moving ? now : null;
    scene.draw(at, answer.read());
    return moving;
  });
  const quiet = () => {
    answers.cancel();
    answeredAt = null;
    answer.reset();
  };
  const run = () => {
    if (state === 'playing') return;
    quiet();
    if (at >= scene.total) at = 0;
    last = null;
    say('playing');
    frames.request();
  };
  const pause = () => {
    if (state !== 'playing') return;
    frames.cancel();
    say('ready');
  };
  const follow = () => (seen && !document.hidden ? wanted && run() : pause());

  scene.draw(still ? scene.total : 0);
  at = still ? scene.total : 0;
  say(still ? 'resting' : 'ready');

  const watch = new IntersectionObserver(([entry]) => {
    if (!entry) return;
    const share = Math.max(entry.intersectionRatio, entry.intersectionRect.height / (entry.rootBounds?.height || Infinity));
    seen = entry.isIntersecting && (seen || share >= BEGINS_FROM);
    follow();
  }, { threshold: SHARES });
  watch.observe(view);
  document.addEventListener('visibilitychange', follow);

  return {
    press() {
      wanted = state !== 'playing';
      if (wanted) run();
      else pause();
    },
    hold(ms) {
      wanted = false;
      frames.cancel();
      quiet();
      at = Math.min(scene.total, Math.max(0, ms));
      scene.draw(at);
      say(at >= scene.total ? 'resting' : 'ready');
    },
    redraw: () => scene.draw(at, answer.read()),
    point(place) {
      if (state !== 'resting' || still) return;
      answer.set(place);
      answers.request();
    },
    destroy() {
      frames.stop();
      answers.stop();
      watch.disconnect();
      document.removeEventListener('visibilitychange', follow);
      scene.destroy?.();
    },
  };
}
