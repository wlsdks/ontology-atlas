import type { StepTrailState } from './monitor-view';

const PENDING: StepTrailState = { status: 'pending', hands: new Map() };

/**
 * Every hand's steps of the last 15 minutes in the repository at `root`, read while the page is
 * visible and `enabled`, the steps switch, is on. A stub until the trail is read: always pending.
 */
export function useStepTrail(_root: string | null, _enabled: boolean): StepTrailState {
  return PENDING;
}
