/** A second tap of the same press comes within this, and a person who reads what stands now does not. */
export const SECOND_TAP_MS = 500;

/**
 * Tells a key that was meant for what had the keyboard before from one for what has it now: the page moved the
 * keyboard by itself, and the key was still down, or was tapped once more.
 */
export function createStrayKey(nowMs: () => number = () => performance.now()) {
  let movedAtMs = -Infinity;
  let isStray = false;
  return {
    /** To be told before the keyboard moves. */
    keyboardMoves() {
      movedAtMs = nowMs();
      isStray = true;
    },
    /** To be asked of every press of the key. One that began too soon stays stray for as long as it is held. */
    takes({ repeat }: { repeat: boolean }): boolean {
      if (!repeat) isStray = nowMs() - movedAtMs < SECOND_TAP_MS;
      return isStray;
    },
  };
}
export type StrayKey = ReturnType<typeof createStrayKey>;
