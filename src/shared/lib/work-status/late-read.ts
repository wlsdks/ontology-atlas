import type { Failed, Reply, SharedCode } from '../atlas-client/call';
import { pollAgain, type CancelDelay } from '../scheduling/delays';

/** The pause after an answer that came with a part missing, which is no failure and names no pause of its own. */
export const PARTIAL_AGAIN_MS = 60_000;

/** A pause under a second is for what passes by itself at once, so it is waited for only so long. */
const SHORT_PAUSE_MS = 1000;
const SHORT_PAUSES_AT_MOST_MS = 10_000;

/**
 * What a reply means to whoever asked. `late`: nothing at all, so what was shown stays and the read
 * may be asked for again after `afterMs`; it is never an empty answer nor a folder not allowed.
 */
export type InTime<T, Code extends string = SharedCode> =
  | { kind: 'ok'; value: T }
  | { kind: 'late'; afterMs: number }
  | { kind: 'failed'; failure: Failed<Code> };

export type Judge = <T, Code extends string>(reply: Reply<T, Code>) => InTime<T, Code>;

/**
 * Names what a reply means by the `retry` of its failure, never by its code: one judge for each
 * read, which adds up the short pauses waited in a row. `paceMs`: how long a loop with a pace of its
 * own waits at least. The loop keeps that pace; the judge only says whether to go on calling it late.
 */
export function createJudge(paceMs = 0): Judge {
  let waitedMs = 0;
  return reply => {
    if (reply.kind === 'failed' && reply.failure.retry.kind === 'after') {
      const { afterMs } = reply.failure.retry;
      if (afterMs >= SHORT_PAUSE_MS) waitedMs = 0;
      else if (waitedMs >= SHORT_PAUSES_AT_MOST_MS) return reply;
      else waitedMs += Math.max(afterMs, paceMs);
      return { kind: 'late', afterMs };
    }
    waitedMs = 0;
    return reply;
  };
}

/** `unsent`: the switch did not reach Rust, so nothing was asked. `unwanted`: the screen went meanwhile. */
export type Switched<T, Code extends string = SharedCode> = InTime<T, Code> | { kind: 'unsent' } | { kind: 'unwanted' };

/** A read Rust answers only once it has heard its switch, which is sent before the first ask and again until it arrives. */
export function createSwitchedRead(turnOn: () => Promise<void>, paceMs: number) {
  const judge = createJudge(paceMs);
  let isToldOn = false;
  return {
    async ask<T, Code extends string>(read: () => Promise<Reply<T, Code> | 'unsent' | 'unwanted'>): Promise<Switched<T, Code>> {
      if (!isToldOn) {
        // Before the wait: a screen that hides during it tells Rust "off", which must stand.
        isToldOn = true;
        try {
          await turnOn();
        } catch {
          isToldOn = false;
          return { kind: 'unsent' };
        }
      }
      const reply = await read();
      return typeof reply === 'string' ? { kind: reply } : judge(reply);
    },
    /** Rust holds "off" now, or may: the next ask sends the switch first. */
    tellAgain() {
      isToldOn = false;
    },
  };
}

interface UntilInTime<T, Code extends string> {
  read: () => Promise<Reply<T, Code>>;
  answered: (answer: T) => void;
  /** Before each pause; what is shown stays. */
  late?: () => void;
  failed: (failure: Failed<Code>) => void;
  /** Whether an answer still misses a part. It is handed on, and asked for again. */
  isPartial?: (answer: T) => boolean;
  /** The pause after any other failure, for a read its screen cannot do without; left out, that failure is the end. */
  failedAgainMs?: number;
}

/** One read for a screen that asks once, and the one place that asks again as a failure says: until it answers, never while hidden. Returns its withdrawal. */
export function readUntilInTime<T, Code extends string>({ read, answered, late, failed, isPartial, failedAgainMs }: UntilInTime<T, Code>): CancelDelay {
  const judge = createJudge();
  let isOver = false;
  let next: CancelDelay | undefined;
  const askIn = (pauseMs: number) => {
    next = pollAgain(() => {
      if (document.visibilityState === 'visible') void ask();
      else askIn(pauseMs);
    }, pauseMs);
  };
  const ask = async () => {
    const reply = judge(await read());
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
