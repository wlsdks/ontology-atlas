import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import type { Scene } from './scene';
import type { PlayState } from './scene-player';

/** So many small pictures may move at once, one row of them: more, and the eye has nowhere to rest. */
const AT_ONCE = 3;
/** The share of a tile that must be on the screen before it plays. */
const SEEN = 0.7;
const LONGEST_STEP_MS = 34;

export interface TilePlayer {
  /** What the one control under all of them does: stop them, go on, or play every one again. */
  press(): void;
  redraw(): void;
  destroy(): void;
}

/**
 * Plays small scenes one after another as they come on the screen, three at a time, each once. One that
 * leaves the screen gives its turn away and goes on when it is seen again.
 */
export function playTiles(tiles: readonly { scene: Scene; view: Element }[], { still, onState }: { still: boolean; onState(state: PlayState): void }): TilePlayer {
  const plays = tiles.map(({ scene, view }) => ({ scene, view, at: still ? scene.total : 0, seen: false }));
  let isStopped = false;
  let last: number | null = null;
  let state: PlayState | null = null;

  const say = (next: PlayState) => {
    if (state === next) return;
    state = next;
    onState(next);
  };
  const left = () => plays.filter(({ at, scene }) => at < scene.total);
  /** One that has begun keeps its turn; the others follow in the page's order. */
  const turns = () => {
    const seen = left().filter((play) => play.seen);
    return [...seen.filter(({ at }) => at > 0), ...seen.filter(({ at }) => at === 0)].slice(0, AT_ONCE);
  };

  const frames = createFrameLoop((now) => {
    const step = last === null ? 0 : Math.min(LONGEST_STEP_MS, now - last);
    last = now;
    for (const play of turns()) {
      play.at = Math.min(play.scene.total, play.at + step);
      play.scene.draw(play.at);
    }
    if (turns().length > 0) return true;
    say(left().length > 0 ? 'ready' : 'resting');
    return false;
  });
  const follow = () => {
    if (isStopped || document.hidden || turns().length === 0) {
      frames.cancel();
      if (left().length > 0) say('ready');
      return;
    }
    if (state !== 'playing') last = null;
    say('playing');
    frames.request();
  };

  for (const { scene, at } of plays) scene.draw(at);
  say(still ? 'resting' : 'ready');

  const watch = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const play = plays.find(({ view }) => view === entry.target);
        if (play) play.seen = entry.isIntersecting && entry.intersectionRatio >= SEEN;
      }
      follow();
    },
    { threshold: [0, SEEN] },
  );
  for (const { view } of plays) watch.observe(view);
  document.addEventListener('visibilitychange', follow);

  return {
    press() {
      isStopped = state === 'playing';
      // Nothing in sight has a turn left, though one that never came into sight may: what is seen plays again,
      // and what is out of sight keeps its end.
      if (!isStopped && turns().length === 0) {
        const again = plays.some(({ seen }) => seen) ? plays.filter(({ seen }) => seen) : plays;
        for (const play of again) {
          play.at = 0;
          play.scene.draw(0);
        }
      }
      follow();
    },
    redraw() {
      for (const { scene, at } of plays) scene.draw(at);
    },
    destroy() {
      frames.stop();
      watch.disconnect();
      document.removeEventListener('visibilitychange', follow);
      for (const { scene } of plays) scene.destroy?.();
    },
  };
}
