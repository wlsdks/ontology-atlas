import type { HandKey, StepTrailRead, TrailStep } from '../tauri-work-status';

/** How far back the page keeps a step that ended, as Rust does; one still running stays. */
export const TRAIL_WINDOW_MS = 15 * 60_000;

/** One hand's steps as the page holds them, oldest first. */
export interface HeldHand extends HandKey {
  knownSinceMs: number;
  steps: readonly TrailStep[];
}

export type HeldHands = ReadonlyMap<string, HeldHand>;

/**
 * `hands` is by `${pid}:${subagent ?? 0}`. It empties when the steps are switched off, when the
 * repository changes and 10 s after the page is hidden, as Rust's own trail does.
 */
export interface StepTrailState {
  status: 'off' | 'pending' | 'read' | 'unsupported';
  hands: HeldHands;
}

/** A hand's key in `HeldHands`: subagents are numbered from 1, so 0 is the session's lead. */
export const handKeyOf = ({ pid, subagent }: HandKey): string => `${pid}:${subagent ?? 0}`;

/** When all of it was over: a command sent to the background goes on after its step; `null` while it runs. */
export const overAtOf = ({ behind, endedAtMs }: TrailStep): number | null => (behind === null ? endedAtMs : behind.endedAtMs);

const inWindow = (step: TrailStep, nowMs: number) => (overAtOf(step) ?? Infinity) >= nowMs - TRAIL_WINDOW_MS;

/**
 * What the page holds after one answer: the hands gone leave first, since one that is also answered
 * comes back anew; then each answered hand takes its changed steps by number and drops those under
 * the lowest Rust still keeps; and every step that ended over 15 minutes ago goes. A hand nothing
 * touched keeps its object, and so does the map. O(steps × log steps).
 */
export function heldAfter(held: HeldHands, answer: StepTrailRead, nowMs: number): HeldHands {
  const hands = new Map(answer.whole ? [] : held);
  for (const hand of answer.gone) hands.delete(handKeyOf(hand));
  for (const { pid, subagent, knownSinceMs, firstSeq, steps } of answer.hands) {
    const key = handKeyOf({ pid, subagent });
    const bySeq = new Map((hands.get(key)?.steps ?? []).map(step => [step.seq, step]));
    for (const step of steps) bySeq.set(step.seq, step);
    const kept = [...bySeq.values()].filter(step => step.seq >= firstSeq).sort((a, b) => a.seq - b.seq);
    hands.set(key, { pid, subagent, knownSinceMs, steps: kept });
  }
  for (const [key, hand] of hands) {
    if (hand.steps.every(step => inWindow(step, nowMs))) continue;
    hands.set(key, { ...hand, steps: hand.steps.filter(step => inWindow(step, nowMs)) });
  }
  const same = hands.size === held.size && [...hands].every(([key, hand]) => held.get(key) === hand);
  return same ? held : hands;
}
