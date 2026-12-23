import { easeMotion, cubicBezierAt } from "@/shared/motion/ease";
import { EXIT_TRANSITION, MOTION } from "@/shared/motion";

/** The app's motion steps, in the milliseconds a frame counts in. */
export const MS = {
  fast: MOTION.fast.duration * 1000,
  base: MOTION.base.duration * 1000,
  settle: MOTION.settle.duration * 1000,
  slow: MOTION.slow.duration * 1000,
  expressive: MOTION.expressive.duration * 1000,
  choreography: MOTION.choreography.duration * 1000,
} as const;

/** One value on its way: from `from` at `at`, to `to` after `ms`; leaving values take the exit curve. */
export interface Tween { from: number; to: number; at: number; ms: number; leaves: boolean; /** The way it was on, run until this one starts. */ before: Tween | null }

export const still = (value: number): Tween => ({ from: value, to: value, at: 0, ms: 0, leaves: false, before: null });

/** How far along a stretch of `ms` from `at` the moment `now` is, 0 to 1 on the app's curve. */
export function along(now: number, at: number, ms: number, leaves = false): number {
  if (now < at) return 0;
  if (now >= at + ms) return 1;
  const t = (now - at) / ms;
  return leaves ? cubicBezierAt(EXIT_TRANSITION.ease, t) : easeMotion(t);
}

export function valueOf(tween: Tween, now: number): number {
  if (now < tween.at && tween.before) return valueOf(tween.before, now);
  return tween.from + (tween.to - tween.from) * along(now, tween.at, tween.ms, tween.leaves);
}

/** Sends the value to `to` from wherever it is at `at`; a value already bound there keeps its way. */
export function send(tween: Tween, to: number, at: number, ms: number, leaves = false): void {
  if (tween.to === to) return;
  const before = { ...tween, before: null };
  tween.from = valueOf(before, at);
  tween.before = before;
  tween.to = to;
  tween.at = at;
  tween.ms = ms;
  tween.leaves = leaves;
}
