import { useCallback, useEffect, useState } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** How long the replay holds each week: about 0.8 s, so 12 weeks pass in under ten seconds. */
export const REPLAY_WEEK_MS = 800;

/** The replay's own toggle carries this attribute; a press on it is the toggle's, not a stop. */
export const REPLAY_TOGGLE_ATTRIBUTE = 'data-replay-toggle';

export interface WeekReplay {
  /** The week shown instead of now, or null for now. */
  shown: number | null;
  playing: boolean;
  /** Starts from the oldest week; under reduced motion it only shows that week, and arrow keys step. */
  start: () => void;
  stop: () => void;
  /** Shows a week (null: now) and stops a running replay. */
  show: (index: number | null) => void;
  /** One week older (-1) or newer (+1), from now when no week is shown. */
  step: (delta: -1 | 1) => void;
}

/**
 * The strip's replay: one week every `REPLAY_WEEK_MS`, oldest first, ending on `endIndex` selected.
 * Any press anywhere stops it where it is.
 */
export function useWeekReplay(weekCount: number, endIndex: number): WeekReplay {
  const reduce = usePrefersReducedMotion();
  const [shown, setShown] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing || shown === null) return;
    if (shown >= weekCount - 1) {
      return holdFor(() => {
        setPlaying(false);
        setShown(endIndex);
      }, REPLAY_WEEK_MS);
    }
    return holdFor(() => setShown(shown + 1), REPLAY_WEEK_MS);
  }, [playing, shown, weekCount, endIndex]);

  useEffect(() => {
    if (!playing) return;
    const stopOnPress = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(`[${REPLAY_TOGGLE_ATTRIBUTE}]`)) return;
      setPlaying(false);
    };
    window.addEventListener('pointerdown', stopOnPress, true);
    window.addEventListener('keydown', stopOnPress, true);
    return () => {
      window.removeEventListener('pointerdown', stopOnPress, true);
      window.removeEventListener('keydown', stopOnPress, true);
    };
  }, [playing]);

  const start = useCallback(() => {
    if (weekCount === 0) return;
    setShown(0);
    setPlaying(!reduce);
  }, [reduce, weekCount]);
  const stop = useCallback(() => setPlaying(false), []);
  const show = useCallback((index: number | null) => {
    setPlaying(false);
    setShown(index);
  }, []);
  const step = useCallback(
    (delta: -1 | 1) => {
      if (weekCount === 0) return;
      setPlaying(false);
      setShown((current) => Math.min(weekCount - 1, Math.max(0, (current ?? weekCount) + delta)));
    },
    [weekCount],
  );

  return { shown: shown !== null && shown < weekCount ? shown : null, playing, start, stop, show, step };
}
