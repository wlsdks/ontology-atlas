import type { HandStateSnapshot } from '../contract';

/** What the desk tells of the hand, or `null` before it has told anything. No screen listens to `hand_state` yet. */
export function useHandState(): HandStateSnapshot | null {
  return null;
}
