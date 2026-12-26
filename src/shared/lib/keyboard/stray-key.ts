import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

/** A second tap of the same press comes within this, and a person who reads what stands now does not. */
export const SECOND_TAP_MS = 500;

export interface KeyboardMove {
  /** The person went there to type, so the first press is meant for it. */
  isOnPurpose?: boolean;
}

/**
 * Tells a key that was meant for what had the keyboard before from one for what has it now: the page moved the
 * keyboard by itself, and the key was still down, or was tapped once more.
 */
export function createStrayKey(nowMs: () => number = () => performance.now()) {
  let movedAtMs = -Infinity;
  let hasMoved = false;
  /** Keys that went down since the keyboard moved and were meant for where it is. */
  const meant = new Set<string>();
  return {
    /** To be told before the keyboard moves. */
    keyboardMoves({ isOnPurpose = false }: KeyboardMove = {}) {
      movedAtMs = isOnPurpose ? -Infinity : nowMs();
      hasMoved = true;
      meant.clear();
    },
    /** To be asked of every press. One that began too soon stays stray for as long as it is held, and none that ends a syllable is. */
    takes(event: KeyboardEvent | ReactKeyboardEvent): boolean {
      if (isImeComposing(event)) return false;
      const { key, repeat } = event;
      if (repeat) return hasMoved && !meant.has(key);
      // These answer, send and stop: a second tap of one does something else where the keyboard stands now.
      const isStray = (key === 'Enter' || key === 'Escape') && nowMs() - movedAtMs < SECOND_TAP_MS;
      if (isStray) meant.delete(key);
      else meant.add(key);
      return isStray;
    },
  };
}
export type StrayKey = ReturnType<typeof createStrayKey>;
