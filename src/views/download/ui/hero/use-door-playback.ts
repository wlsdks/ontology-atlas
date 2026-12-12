import { useCallback, useEffect, useRef, useState } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useMotionPaused } from '@/shared/motion/motion-pause';
import { MOTION, MOTION_EASE } from '@/shared/motion/tokens';

import { type DoorMotion, type DoorSequence, doorTracks, type MotionSteps } from '../../model/door-motion';

/**
 * `rest` is the prerendered state (the before picture shows only where scripts and motion run),
 * `playing` while the door's animations run, `done` the after picture alone: the end state.
 */
export type DoorPhase = 'rest' | 'playing' | 'done';

/** How much of a picture must be on screen before its door plays. */
const IN_VIEW_SHARE = 0.35;

/** The ramp from its JS mirror (`MOTION`); the set-down curve, which has none, from its token. */
function readSteps(): MotionSteps {
  const ms = (step: keyof typeof MOTION) => MOTION[step].duration * 1000;
  return {
    fast: ms('fast'),
    base: ms('base'),
    settle: ms('settle'),
    slow: ms('slow'),
    choreography: ms('choreography'),
    ease: `cubic-bezier(${MOTION_EASE.join(', ')})`,
    place: getComputedStyle(document.documentElement).getPropertyValue('--motion-ease-place').trim(),
  };
}

/**
 * Plays a door once when its picture comes into view, then holds the end state and offers Replay.
 * Reduced motion, the page's motion pause, or a picture without pieces skip straight to the end.
 * The animations pause while the picture is off screen or the tab is hidden.
 */
export function useDoorPlayback(motion: DoorMotion | null, sequence: DoorSequence) {
  const figureRef = useRef<HTMLElement | null>(null);
  const [played, setPlayed] = useState<DoorPhase>('rest');
  const [run, setRun] = useState(0);
  const reduced = usePrefersReducedMotion();
  const paused = useMotionPaused();
  const stillOnly = !motion || reduced || paused;
  const phase: DoorPhase = stillOnly ? 'done' : played;

  useEffect(() => {
    const figure = figureRef.current;
    if (phase !== 'rest' || stillOnly || !figure || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setPlayed('playing');
      },
      { threshold: IN_VIEW_SHARE },
    );
    observer.observe(figure);
    return () => observer.disconnect();
  }, [phase, stillOnly]);

  useEffect(() => {
    const figure = figureRef.current;
    if (phase !== 'playing' || !motion || !figure) return;
    const steps = readSteps();
    const offset = run === 0 ? sequence.delayFor(motion.door, performance.now(), steps) : 0;
    const animations = doorTracks(motion, steps).flatMap((track) => {
      const layer = figure.querySelector<HTMLElement>(`[data-door-layer="${track.target}"]`);
      if (!layer) return [];
      return [layer.animate(track.keyframes, { delay: track.delay + offset, duration: track.duration, easing: track.easing, fill: 'both' })];
    });
    let cancelled = false;
    void Promise.all(animations.map((animation) => animation.finished)).then(
      () => {
        if (!cancelled) setPlayed('done');
      },
      () => undefined,
    );
    let visible = true;
    const sync = () => {
      for (const animation of animations) {
        if (visible && !document.hidden) animation.play();
        else animation.pause();
      }
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1]!.isIntersecting;
      sync();
    });
    observer.observe(figure);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelled = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      for (const animation of animations) animation.cancel();
    };
  }, [phase, run, motion, sequence]);

  const replay = useCallback(() => {
    setRun((count) => count + 1);
    setPlayed('playing');
  }, []);

  return { figureRef, phase, replay, canReplay: phase === 'done' && !stillOnly };
}
