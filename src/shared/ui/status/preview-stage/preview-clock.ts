import { MOTION, STAGGER } from '@/shared/motion/tokens';
import { SPRING, springEasing, springSettleMs, springState, springVisualMs, type Spring } from '@/shared/motion/spring';

/** The motion ramp in milliseconds, read from the one JS copy of `--motion-*` (`shared/motion/tokens.ts`). */
export const BEAT = {
  fast: MOTION.fast.duration * 1000,
  base: MOTION.base.duration * 1000,
  settle: MOTION.settle.duration * 1000,
  slow: MOTION.slow.duration * 1000,
  expressive: MOTION.expressive.duration * 1000,
  choreography: MOTION.choreography.duration * 1000,
  stagger: STAGGER * 1000,
} as const;

/** Everything a specimen moves runs and is still by then: arrive, assemble, rest. */
export const PREVIEW_BUDGET_MS = 2500;

export interface SpringMotion {
  /** The `linear()` curve `springEasing()` writes, for a CSS animation's timing function. */
  easing: string;
  /** How long the curve runs: the spring within the settle band. */
  durationMs: number;
  /** When the moving thing reads as arrived (the visual band): the moment a count ticks. */
  landMs: number;
  /** When it has covered half its distance: where a moving row passes another. */
  halfMs: number;
}

function halfway(spring: Spring): number {
  for (let ms = 0; ms < 2000; ms += 1) if (springState(spring, ms / 1000).x >= 0.5) return ms;
  return 0;
}

function springMotion(spring: Spring): SpringMotion {
  return { easing: springEasing(spring), durationMs: springSettleMs(spring), landMs: springVisualMs(spring), halfMs: halfway(spring) };
}

/** The two house springs the specimens ride: `control` drops a small mark, `surface` carries a row. */
export const PREVIEW_SPRING = { control: springMotion(SPRING.control), surface: springMotion(SPRING.surface) } as const;

/** How a specimen's plate is playing: the first arrival, a replay of its assemble beat, or the rest frame alone. */
export type PreviewRunKind = 'arrive' | 'replay' | 'still';

export interface PreviewRun {
  kind: PreviewRunKind;
  /** Changes with every run, so a replay restarts its CSS animations from their first frame. */
  id: number;
}

/**
 * A specimen's choreography as data. `end` is when the last thing is still. A replay first clears what
 * the assemble beat drew (one `--motion-fast` leave), then runs that beat again: every assemble part's
 * delay moves by `replayShift`, so the replay is still at `end + replayShift`.
 */
export interface PreviewTimeline {
  end: number;
  replayShift: number;
}

/** How many of `times` have passed at `t` (all of them under `still`). */
export function landedBy(times: readonly number[], t: number): number {
  let count = 0;
  for (const at of times) if (at <= t) count += 1;
  return count;
}

/** An arrival waits out the pane's own crossfade (`--motion-base`), so its first beat is seen whole. */
export const ARRIVE_LEAD_MS = BEAT.base;

/** How far a run moves every part's delay: the arrival's lead, or a replay's shift. */
export function runShift(timeline: PreviewTimeline, kind: PreviewRunKind): number {
  if (kind === 'arrive') return ARRIVE_LEAD_MS;
  return kind === 'replay' ? timeline.replayShift : 0;
}

/** When a run is still. */
export function runEnd(timeline: PreviewTimeline, kind: PreviewRunKind): number {
  return kind === 'still' ? 0 : timeline.end + runShift(timeline, kind);
}

/** A CSS time from milliseconds, rounded so the inline style stays short. */
export const ms = (value: number): string => `${Math.round(value)}ms`;
