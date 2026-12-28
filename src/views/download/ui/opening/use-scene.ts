import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import type { StageScene } from '../../lib/scene/fetch-scene';
import { watchPixelDensity } from '../../lib/scene/pixel-density';
import { playScene, type PlayState, type ScenePlayer } from '../../lib/scene/scene-player';

export interface PlayedScene {
  /** Null while there is nothing to control: no scene has come yet, or the last one asked for could not. */
  state: PlayState | null;
  /** The state is still the scene's before this one: its successor is on the way and answers no press. */
  waiting: boolean;
  /** The scene asked for could not be fetched or staged. */
  failed: boolean;
  press(): void;
  /** The pointer's place in the window, or null when it left. */
  point(place: { clientX: number; clientY: number } | null): void;
}

/**
 * Puts a scene on a stage and plays it. `fetchScene` must keep its identity, since another one takes
 * the scene down and brings the next; one that arrives after it was replaced never reaches the stage.
 * `null` brings nothing yet.
 */
export function useScene(stage: RefObject<HTMLElement | null>, fetchScene: (() => Promise<StageScene>) | null, share = 0): PlayedScene {
  const still = usePrefersReducedMotion();
  const player = useRef<ScenePlayer | null>(null);
  const [played, setPlayed] = useState<{ of: typeof fetchScene; state: PlayState | null } | null>(null);

  useEffect(() => {
    const host = stage.current;
    if (!host || !fetchScene) return;
    let left = false;
    const say = (state: PlayState | null) => setPlayed({ of: fetchScene, state });
    const resized = new ResizeObserver(() => player.current?.redraw());
    // The controls inside a scene are its own markup, so their presses are heard on the stage.
    const pressed = ({ target }: MouseEvent) => {
      const act = target instanceof Element ? target.closest<HTMLElement>('[data-act]')?.dataset.act : undefined;
      if (act) player.current?.act(act);
    };
    const stopWatchingDensity = watchPixelDensity(() => player.current?.redraw());
    void fetchScene()
      .then((stageScene) => {
        if (left) return;
        host.addEventListener('click', pressed);
        player.current = playScene(stageScene(host), { view: host, onState: say, still, share });
        resized.observe(host);
      })
      .catch(() => {
        // The scene after it may already stand on the stage.
        if (left) return;
        host.replaceChildren();
        say(null);
      });
    return () => {
      left = true;
      resized.disconnect();
      host.removeEventListener('click', pressed);
      stopWatchingDensity();
      player.current?.destroy();
      player.current = null;
      host.replaceChildren();
    };
  }, [fetchScene, share, stage, still]);

  return {
    state: played?.state ?? null,
    waiting: fetchScene !== null && played !== null && played.of !== fetchScene,
    failed: played !== null && played.state === null,
    press: () => player.current?.press(),
    point(place) {
      const box = stage.current?.getBoundingClientRect();
      player.current?.point(place && box ? { x: place.clientX - box.left, y: place.clientY - box.top } : null);
    },
  };
}
