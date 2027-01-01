import { useEffect, useLayoutEffect, useRef } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

import { createCellPlayer, type CellPlayer } from '../lib/cell-player';
import { arrivingRuns, HELD_CELL, LAUGH_RUN, NEW_STEP_RUN, NOTICED, type FigureCell, type MoruReason } from '../model/figure-clips';
import { REST_RUN } from '../model/rest-life';
import type { MoruState } from '../model/shown-state';
import { useRestLife } from './use-rest-life';

interface MoruSpriteProps extends Partial<MoruReason> {
  state: MoruState;
  stepKey: string | null;
  /** What a hand on him shows instead of his state: noticed, pressed or lifted. */
  held: FigureCell | null;
  size: 64 | 128;
  restMoves: boolean;
  /** How often he was stroked so far. */
  laughs?: number;
}

/** His drawing at 64 and 128: one held cell, and a clip only when something changed. */
export function MoruSprite({ state, stepKey, held, size, restMoves, laughs = 0, isThankful = false, isProud = false }: MoruSpriteProps) {
  const stripRef = useRef<HTMLSpanElement>(null);
  const playerRef = useRef<CellPlayer | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const drawn = useRef<{ state: MoruState; stepKey: string | null; held: FigureCell | null; laughs: number } | null>(null);
  const isLaughing = useRef(false);

  useLayoutEffect(() => {
    const player = createCellPlayer(stripRef.current!, size);
    playerRef.current = player;
    drawn.current = null;
    return () => player.stop();
  }, [size]);

  useLayoutEffect(() => {
    const player = playerRef.current!;
    const before = drawn.current;
    drawn.current = { state, stepKey, held, laughs };
    const rest = HELD_CELL[state];
    if (state === 'resting' && before?.state === state && (held === null || held === NOTICED) && !reducedMotion) {
      if (isLaughing.current && player.isPlaying) return player.thenHold(held ?? rest);
      if (before.laughs !== laughs) {
        isLaughing.current = true;
        return player.play([LAUGH_RUN], held ?? rest);
      }
    }
    isLaughing.current = false;
    if (held) return player.hold(held);
    if (!before || reducedMotion) return player.hold(rest);
    if (before.state !== state) return player.play(arrivingRuns(before.state, state, { isThankful, isProud }), rest);
    if (before.held) return player.hold(rest);
    if (state === 'working' && before.stepKey !== stepKey && !player.isPlaying) player.play([NEW_STEP_RUN], rest);
  }, [state, stepKey, held, laughs, isThankful, isProud, reducedMotion, size]);

  useRestLife(state === 'resting' && held === null && restMoves && !reducedMotion, stripRef, (move) => {
    const { runs, held: cell } = REST_RUN[move];
    playerRef.current?.play(runs, cell);
  });

  return (
    <span className="block overflow-hidden" style={{ width: size, height: size }}>
      <span ref={stripRef} data-testid="moru-strip" className="block bg-no-repeat [image-rendering:pixelated]" />
    </span>
  );
}

/** Decodes what the next press may show, once, off the critical path. */
export function useDecoded(urls: readonly string[]): void {
  const joined = urls.join('\n');
  useEffect(() => {
    const images = joined.split('\n').map((url) => {
      const image = new Image();
      image.src = url;
      return image;
    });
    // Held while he is on the screen: a decoded image nobody holds may be thrown away.
    return () => void images.splice(0);
  }, [joined]);
}
