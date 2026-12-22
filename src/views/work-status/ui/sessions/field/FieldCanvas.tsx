import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { createFrameLoop, frameTween } from '@/shared/lib/scheduling/frame-loop';
import { MOTION } from '@/shared/motion';

import type { FieldGeometry } from './field-geometry';
import { nextGlowAtMs, risenWith, type Risen } from './field-glow';
import { onlyOf, type Mark } from './field-marks';
import { clearedContext, paintGround, paintLights, readInks, type FieldInks } from './field-paint';

const QUIET_MS = MOTION.settle.duration * 1000;
const FILTER_MS = MOTION.base.duration * 1000;

const subscribeScreen = (listener: () => void) => {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
};
const readPixelRatio = () => window.devicePixelRatio;

export interface FieldCanvasProps {
  field: FieldGeometry;
  width: number;
  height: number;
  /** Every session's marks, oldest act first. */
  marks: readonly Mark[];
  /** Before the lights are read, and again after a long hide: what is lit then was lit before and does not arrive. */
  isUnlit: boolean;
  /** The one session shown; `null` for all. */
  only: string | null;
  isDimmed: boolean;
}

/**
 * The field in two layers: plates and grey dots, painted when they change; and the lights, painted
 * when one changes and each frame only while a glow rises or goes out. At rest no frame is asked.
 */
export function FieldCanvas({ field, width, height, marks, isUnlit, only, isDimmed }: FieldCanvasProps) {
  const ground = useRef<HTMLCanvasElement>(null);
  const lights = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [inks, setInks] = useState<FieldInks | null>(null);
  const still = usePrefersReducedMotion();
  const pixelRatio = useSyncExternalStore(subscribeScreen, readPixelRatio);
  useLayoutEffect(() => setInks(readInks(probe.current!)), []);
  useEffect(() => {
    const canvases = [ground.current!, lights.current!];
    // WebKit keeps a removed canvas's pixels until it is collected.
    return () => canvases.forEach(canvas => Object.assign(canvas, { width: 0, height: 0 }));
  }, []);

  const shown = useMemo(() => onlyOf(marks, only), [marks, only]);
  const awake = useMemo(() => [...new Set(shown.map(mark => field.home[mark.dot]!))].sort((a, b) => a - b).join(), [shown, field]);

  const stood = useRef<{ field: FieldGeometry; quiet: Float32Array } | null>(null);
  useLayoutEffect(() => {
    if (!inks) return undefined;
    const isAwake = new Set(awake.split(',').filter(Boolean).map(Number));
    const target = Float32Array.from(field.plates, (_, plate) => (isAwake.has(plate) ? 0 : 1));
    const from = stood.current?.field === field ? stood.current.quiet : target;
    const paint = (turned: number) => {
      const quiet = target.map((end, plate) => from[plate]! + (end - from[plate]!) * turned);
      stood.current = { field, quiet };
      const context = clearedContext(ground.current!, width, height);
      if (context) paintGround(context, field, inks, quiet);
    };
    const isMoving = !still && from.some((value, plate) => value !== target[plate]);
    paint(isMoving ? 0 : 1);
    return isMoving ? frameTween(QUIET_MS, paint) : undefined;
  }, [inks, field, width, height, awake, still, pixelRatio]);

  const lit = useRef<{ generation: number; risen: Risen; shown: readonly Mark[]; only: string | null } | null>(null);
  useLayoutEffect(() => {
    if (!inks) return undefined;
    const before = lit.current?.generation === field.generation ? lit.current : null;
    const risen = risenWith(before?.risen ?? null, marks, Date.now());
    lit.current = isUnlit ? null : { generation: field.generation, risen, shown, only };
    const leaving = before && before.only !== only && !still ? before.shown : null;
    const startedAtMs = performance.now();
    let waiting: CancelDelay | undefined;
    const paint = () => {
      const context = clearedContext(lights.current!, width, height);
      const nowMs = Date.now();
      const turned = leaving ? Math.min(1, (performance.now() - startedAtMs) / FILTER_MS) : 1;
      const drawn = turned < 1 && leaving ? crossfaded(leaving, shown, turned) : shown.map(mark => ({ mark, alpha: 1 }));
      if (context) paintLights(context, field, inks, drawn, { nowMs, risen, still, isDimmed });
      const nextAtMs = nextGlowAtMs(shown, risen, nowMs, still);
      if (turned < 1 || (nextAtMs !== null && nextAtMs <= nowMs)) return true;
      if (nextAtMs !== null) waiting = holdFor(loop.request, nextAtMs - nowMs);
      return false;
    };
    const loop = createFrameLoop(paint);
    if (paint()) loop.request();
    return () => {
      loop.stop();
      waiting?.();
    };
  }, [inks, field, width, height, marks, isUnlit, shown, only, isDimmed, still, pixelRatio]);

  return (
    <>
      <span ref={probe} hidden />
      <canvas ref={ground} aria-hidden data-testid="field-ground" className="absolute left-0 top-0" style={{ width, height }} />
      <canvas ref={lights} aria-hidden data-testid="field-lights" data-lit={shown.length} data-twice={shown.filter(mark => mark.twice).length} className="absolute left-0 top-0" style={{ width, height }} />
    </>
  );
}

/** A mark drawn alike before and after stays whole; the others give way to each other. */
function crossfaded(before: readonly Mark[], after: readonly Mark[], turned: number): { mark: Mark; alpha: number }[] {
  const lookOf = ({ dot, parts: [part], twice }: Mark) => `${dot}:${part!.session?.key}:${part!.uncommitted}:${twice}`;
  const stay = new Set(before.map(lookOf));
  const arrive = new Set(after.map(lookOf));
  return [
    ...before.filter(mark => !arrive.has(lookOf(mark))).map(mark => ({ mark, alpha: 1 - turned })),
    ...after.map(mark => ({ mark, alpha: stay.has(lookOf(mark)) ? 1 : turned })),
  ];
}
