/**
 * The four delays Atlas keeps, each named for what it waits for. A delay that fits none of them is
 * a guess about when something else is done: fix the order instead (a commit, a layout effect, an
 * event the other side sends).
 */

/** Withdraws a pending delay; after the delay ran it does nothing. */
export type CancelDelay = () => void;

function after(callback: () => void, ms: number): CancelDelay {
  const timer = setTimeout(callback, Math.max(0, ms));
  return () => clearTimeout(timer);
}

/** The next round of a poll, a throttle window's end, or a retry's back-off: `run` again after `ms`. */
export function pollAgain(run: () => void, ms: number): CancelDelay {
  return after(run, ms);
}

/** The bound on a wait for something that may never come: an answer, an event, a stalled download. */
export function deadline(onExpired: () => void, ms: number): CancelDelay {
  return after(onExpired, ms);
}

/** How long something a person sees stays: feedback, a notice, an arrival, an exit, a beat of a sequence. */
export function holdFor(onEnd: () => void, ms: number): CancelDelay {
  return after(onEnd, ms);
}

/** Work that follows input once it has been still for `ms`: a read after edits settle, a mirror after the camera rests. */
export function afterRest(run: () => void, ms: number): CancelDelay {
  return after(run, ms);
}
