import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { SCENES, type MeasuredScenes, type SceneId } from '../../lib/core/scenes';
import { scenePoser, type ScenePoser } from './pose-scene';

const PLAYS_MS: Readonly<Record<SceneId, number>> = { tickets: 4600, harness: 3600, computer: 4600, menuBar: 6400, constellation: 3600 };
/** The picture stands up out of the dark first. */
const STANDS_UP_MS = 450;
/** So much of a picture is seen before it plays. */
const PLAYS_FROM = 0.55;

export type Played = 'waits' | 'plays' | 'over';
const ALL_WAIT = Object.fromEntries(SCENES.map((id) => [id, 'waits'])) as Record<SceneId, Played>;

/** On a wide page each picture plays once as it is reached, and one at a time; then it rests, with a press to see it again. */
export function useWideTurns(section: RefObject<HTMLElement | null>, measured: MeasuredScenes, isTold: boolean) {
  const [played, setPlayed] = useState(ALL_WAIT);
  const start = useRef<(id: SceneId) => void>(() => {});

  useEffect(() => {
    if (!isTold) return undefined;
    const stages = new Map(SCENES.map((id) => [id, section.current!.querySelector<HTMLElement>(`[data-stage="${id}"]`)!]));
    const posers = new Map<SceneId, ScenePoser>(SCENES.map((id) => [id, scenePoser(stages.get(id)!, id, 'wide', measured)]));
    for (const poser of posers.values()) poser.pose(0);
    const waiting = new Set<SceneId>(SCENES);
    const shares = new Map<SceneId, number>();
    let now: { id: SceneId; startedAt: number | null } | null = null;
    const frames = createFrameLoop((time) => {
      if (!now) return false;
      now.startedAt ??= time + STANDS_UP_MS;
      const at = Math.min(1, Math.max(0, (time - now.startedAt) / PLAYS_MS[now.id]));
      posers.get(now.id)!.pose(at);
      if (at < 1) return true;
      const { id } = now;
      now = null;
      setPlayed((all) => ({ ...all, [id]: 'over' }));
      next();
      return false;
    });
    const play = (id: SceneId) => {
      if (now && now.id !== id) {
        posers.get(now.id)!.pose(1);
        const { id: left } = now;
        setPlayed((all) => ({ ...all, [left]: 'over' }));
      }
      waiting.delete(id);
      posers.get(id)!.pose(0);
      now = { id, startedAt: null };
      setPlayed((all) => ({ ...all, [id]: 'plays' }));
      frames.request();
    };
    const next = () => {
      if (now && shares.get(now.id)! >= PLAYS_FROM) return;
      const seen = [...waiting].filter((id) => (shares.get(id) ?? 0) >= PLAYS_FROM).sort((one, other) => shares.get(other)! - shares.get(one)!)[0];
      if (seen) play(seen);
    };
    start.current = play;
    const watch = new IntersectionObserver((entries) => {
      for (const { target, intersectionRatio } of entries) shares.set((target as HTMLElement).dataset.stage as SceneId, intersectionRatio);
      next();
    }, { threshold: [0, PLAYS_FROM, 0.8] });
    for (const stage of stages.values()) watch.observe(stage);
    return () => {
      watch.disconnect();
      frames.stop();
      for (const poser of posers.values()) poser.clear();
      start.current = () => {};
      setPlayed(ALL_WAIT);
    };
  }, [isTold, measured, section]);

  const replay = useCallback((id: SceneId) => start.current(id), []);
  return { played, replay };
}
