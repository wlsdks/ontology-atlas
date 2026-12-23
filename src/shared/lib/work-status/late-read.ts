import type { OperationFailure } from '@/shared/contract/failure';
import type { Reply } from '../atlas-client/call';
import { pollAgain, type CancelDelay } from '../scheduling/delays';

/** The pause after an answer that came with a part missing, which is no failure and names no pause of its own. */
export const PARTIAL_AGAIN_MS = 60_000;

/** How long a read may answer that it is still starting before nobody waits for it any more. */
const STARTING_AT_MOST_MS = 10_000;
const STARTING = 'starting';

/**
 * What a reply means to whoever asked. `late`: nothing at all, so what was shown stays and the read
 * may be asked for again after `afterMs`; it is never an empty answer nor a folder not allowed.
 */
export type InTime<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'late'; afterMs: number }
  | { kind: 'failed'; failure: OperationFailure };

/**
 * The one place that decides whether a failure is asked about again, by the `retry` it carries. One
 * for each screen's read: it holds since when that read has only been starting.
 */
export function readsInTime(): <T>(reply: Reply<T>) => InTime<T> {
  let startingSinceMs: number | null = null;
  return reply => {
    if (reply.kind === 'ok') {
      startingSinceMs = null;
      return reply;
    }
    const { code, retry } = reply.failure;
    startingSinceMs = code === STARTING ? startingSinceMs ?? Date.now() : null;
    const isStuck = startingSinceMs !== null && Date.now() - startingSinceMs >= STARTING_AT_MOST_MS;
    return retry.kind === 'after' && !isStuck ? { kind: 'late', afterMs: retry.afterMs } : reply;
  };
}

interface UntilInTime<T> {
  read: () => Promise<Reply<T>>;
  answered: (answer: T) => void;
  /** Before each pause; what is shown stays. */
  late?: () => void;
  failed: (failure: OperationFailure) => void;
  /** Whether an answer still misses a part. It is handed on, and asked for again. */
  isPartial?: (answer: T) => boolean;
  /** The pause after any other failure, for a read its screen cannot do without; left out, that failure is the end. */
  failedAgainMs?: number;
}

/** One read for a screen that asks once: asked again until it answers in time, never while hidden. Returns its withdrawal. */
export function readUntilInTime<T>({ read, answered, late, failed, isPartial, failedAgainMs }: UntilInTime<T>): CancelDelay {
  const inTime = readsInTime();
  let isOver = false;
  let next: CancelDelay | undefined;
  const askIn = (pauseMs: number) => {
    next = pollAgain(() => {
      if (document.visibilityState === 'visible') void ask();
      else askIn(pauseMs);
    }, pauseMs);
  };
  const ask = async () => {
    const reply = inTime(await read());
    if (isOver) return;
    if (reply.kind === 'ok') {
      answered(reply.value);
      if (isPartial?.(reply.value)) askIn(PARTIAL_AGAIN_MS);
    } else if (reply.kind === 'late') {
      late?.();
      askIn(reply.afterMs);
    } else {
      failed(reply.failure);
      if (failedAgainMs !== undefined) askIn(failedAgainMs);
    }
  };
  void ask();
  return () => {
    isOver = true;
    next?.();
  };
}
