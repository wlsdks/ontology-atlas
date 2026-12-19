import { frameTween } from '@/shared/lib/scheduling/frame-loop';
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { easeMotion } from "@/shared/motion/ease";
import { MOTION } from "@/shared/motion/tokens";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

const noopSubscribe = () => () => {};

/**
 * Below this, the first frames paint a rounded-down number that reads as the answer (a target of
 * 1 shows `0`), so small targets render themselves.
 */
const MIN_COUNTABLE_TARGET = 3;

/**
 * Counts 0 → target once on mount on the settle clock, unless `intro` is false, which starts at
 * the target. A later `target` change snaps unless `animateChanges` is set, which moves from the
 * value last drawn and suits a change the reader is watching for.
 * Render with `tabular-nums`; reduced motion shows the final value immediately.
 */
export function useCountUp(
  target: number,
  durationMs = MOTION.settle.duration * 1000,
  options: { animateChanges?: boolean; intro?: boolean } = {},
): number {
  const intro = options.intro !== false;
  const reduce = usePrefersReducedMotion();
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [introTarget] = useState(target);
  const canAnimate =
    hydrated &&
    !reduce &&
    typeof requestAnimationFrame === "function" &&
    (!intro || Math.abs(introTarget) >= MIN_COUNTABLE_TARGET);
  const [value, setValue] = useState(intro ? 0 : target);
  const introDone = useRef(!intro);
  const synced = useRef(false);
  /** The intro reads the live target, so a vault arriving mid-intro is where it lands. */
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  }, [target]);

  useEffect(() => {
    if (!canAnimate || introDone.current) return;
    introDone.current = true;
    return frameTween(durationMs, (t) => setValue(t < 1 ? Math.round(targetRef.current * easeMotion(t)) : targetRef.current));
  }, [canAnimate, durationMs]);

  const valueRef = useRef(intro ? 0 : target);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  const animateChanges = options.animateChanges === true;

  useEffect(() => {
    if (!synced.current) {
      synced.current = true;
      return;
    }
    if (!animateChanges || !canAnimate || !introDone.current) {
      setValue(target);
      return;
    }
    const from = valueRef.current;
    if (from === target) return;
    return frameTween(durationMs, (t) => setValue(t < 1 ? Math.round(from + (target - from) * easeMotion(t)) : target));
  }, [target, animateChanges, canAnimate, durationMs]);

  return canAnimate ? value : target;
}
