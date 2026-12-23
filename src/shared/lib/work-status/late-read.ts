import { DEADLINE_PASSED } from '../atlas-client/call';
import { pollAgain, type CancelDelay } from '../scheduling/delays';

/**
 * What a read says when its deadline passed: nothing. What was shown stays, and the read is asked for
 * again after a pause counted from its end. It is never an empty answer nor a folder not allowed.
 */
export const LATE = Symbol('late read');
export type Late = typeof LATE;

/** The pause after a read of Git that was late, or came with a part missing. */
export const LATE_AGAIN_MS = 60_000;

/** The pause after the reading of one command was refused, which Rust takes from memory. */
export const COMMAND_AGAIN_MS = 1000;

/** The answer or `LATE`, which its type makes every caller handle. Any other failure rejects. */
export async function inTime<T>(read: Promise<T>): Promise<T | Late> {
  try {
    return await read;
  } catch (code) {
    if (code === DEADLINE_PASSED) return LATE;
    throw code;
  }
}

interface UntilInTime<T> {
  read: () => Promise<T | Late>;
  answered: (answer: T) => void;
  /** Before each pause; what is shown stays. */
  late?: () => void;
  failed: (error: unknown) => void;
  /** Whether an answer still misses a part. It is handed on, and asked for again. */
  isPartial?: (answer: T) => boolean;
  pauseMs?: number;
}

/** One read for a screen that asks once: asked again until it answers in time, never while hidden. Returns its withdrawal. */
export function readUntilInTime<T>({ read, answered, late, failed, isPartial, pauseMs = LATE_AGAIN_MS }: UntilInTime<T>): CancelDelay {
  let isOver = false;
  let next: CancelDelay | undefined;
  const ask = async () => {
    try {
      const answer = await inTime(read());
      if (isOver) return;
      if (answer === LATE) late?.();
      else answered(answer);
      if (answer === LATE || isPartial?.(answer)) next = pollAgain(again, pauseMs);
    } catch (error) {
      if (!isOver) failed(error);
    }
  };
  const again = () => {
    if (document.visibilityState === 'visible') void ask();
    else next = pollAgain(again, pauseMs);
  };
  void ask();
  return () => {
    isOver = true;
    next?.();
  };
}
