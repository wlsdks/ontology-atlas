import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

import { CELL_PX } from './moru-floor';
import { moruFloorPlayer, type FloorScene } from './moru-floor-player';
import { nextCelebration, type StageMemory } from './moru-playlist';

/** The still pose: the shared neutral first cell, centred, as reduced motion and a missing observer show it. */
const STILL_ROW = 'think';

/**
 * Moru on a floor as wide as the work band: it walks, stops and acts there. The floor's height is
 * one cell whatever Moru does, so the text under it never moves. `memoryRef` outlives the floor, so the
 * next turn remembers where Moru stood and what it last did.
 */
export function MoruFloor({ scene, memoryRef, onFinishStart }: { scene: FloorScene; memoryRef: RefObject<StageMemory>; onFinishStart: () => void }) {
  const floorRef = useRef<HTMLDivElement>(null);
  const walkerRef = useRef<HTMLSpanElement>(null);
  const cellRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const still = reducedMotion || typeof IntersectionObserver === 'undefined';
  const player = useRef<ReturnType<typeof moruFloorPlayer> | null>(null);
  const onFinishStartRef = useRef(onFinishStart);
  useEffect(() => {
    onFinishStartRef.current = onFinishStart;
  }, [onFinishStart]);

  const sceneRef = useRef(scene);
  useEffect(() => {
    sceneRef.current = scene;
    player.current?.scene(scene);
    const cell = cellRef.current;
    if (!still || !scene.finishing || !cell || cell.dataset.moruMotion !== STILL_ROW) return;
    // Still, the finishing gesture is its first pose: the same neutral pose on the gesture's own row.
    const finish = nextCelebration(memoryRef.current);
    memoryRef.current = finish.memory;
    cell.dataset.moruMotion = finish.motion;
    cell.style.backgroundImage = `url(/brand/mascot-${finish.motion}-row-128.png)`;
    onFinishStartRef.current();
  }, [memoryRef, scene, still]);

  // Before paint, so the first frame already stands Moru where it was.
  useLayoutEffect(() => {
    const floor = floorRef.current, walker = walkerRef.current, cell = cellRef.current;
    if (still || !floor || !walker || !cell) return undefined;
    const playing = moruFloorPlayer({
      floor,
      walker,
      cell,
      memory: memoryRef.current,
      scene: sceneRef.current,
      onMemory: (next) => {
        memoryRef.current = next;
      },
      onFinishStart: () => onFinishStartRef.current(),
    });
    player.current = playing;
    return () => {
      playing.destroy();
      player.current = null;
    };
  }, [memoryRef, still]);

  return (
    <div
      ref={floorRef}
      aria-hidden="true"
      data-testid="moru-floor"
      data-waiting-motion={still ? 'still' : 'paused'}
      className="atlas-moru-floor pointer-events-none relative h-32 w-full shrink-0"
    >
      <span
        ref={walkerRef}
        data-testid="moru-floor-walker"
        className="absolute left-0 top-0 size-32"
        style={still ? { left: '50%', marginLeft: -CELL_PX / 2 } : undefined}
      >
        <span
          ref={cellRef}
          data-testid="moru-floor-cell"
          data-moru-motion={STILL_ROW}
          className="atlas-moru-floor-cell block size-32"
          style={{ backgroundImage: `url(/brand/mascot-${STILL_ROW}-row-128.png)`, backgroundSize: `auto ${CELL_PX}px` }}
        />
      </span>
    </div>
  );
}
