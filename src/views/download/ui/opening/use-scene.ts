import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { playScene, type PlayState, type ScenePlayer } from '../../lib/scene/scene-player';
import type { StageScene } from './scenes';

export interface PlayedScene {
  /** Null while there is nothing to control: the scene is on its way, or could not be fetched. */
  state: PlayState | null;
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
  const [state, setState] = useState<PlayState | null>(null);

  useEffect(() => {
    const host = stage.current;
    if (!host || !fetchScene) return;
    let left = false;
    const resized = new ResizeObserver(() => player.current?.redraw());
    void fetchScene().then(
      (stageScene) => {
        if (left) return;
        player.current = playScene(stageScene(host), { view: host, onState: setState, still, share });
        resized.observe(host);
      },
      () => setState(null),
    );
    return () => {
      left = true;
      resized.disconnect();
      player.current?.destroy();
      player.current = null;
      host.replaceChildren();
    };
  }, [fetchScene, share, stage, still]);

  return {
    state,
    press: () => player.current?.press(),
    point(place) {
      const box = stage.current?.getBoundingClientRect();
      player.current?.point(place && box ? { x: place.clientX - box.left, y: place.clientY - box.top } : null);
    },
  };
}
