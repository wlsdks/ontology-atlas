import { pollAgain, type CancelDelay } from '../scheduling/delays';

/** What a screen shows of something that changes by itself. */
export interface LiveFact<T> {
  /** `undefined` before the first answer. */
  value: T | undefined;
  /** The value is from before: the last read failed, hangs, or the window was hidden and the next has not answered. */
  isOld: boolean;
  /** The last read failed. The next comes later each time, up to a minute. */
  hasFailed: boolean;
}

export interface Fact {
  /** One name for one kind of answer: two screens that ask by the same name share its reads. */
  name: string;
  /** Whose answer it is. Another one starts from nothing. */
  repository: string;
  everyMs: number;
}

/** A read that has not answered within this many paces leaves an old value. */
const PACES_UNTIL_OLD = 3;
const LONGEST_BACK_OFF_MS = 60_000;

/** Of a clock nobody can set back, which would stop every read until it caught up. */
const nowMs = () => performance.now();

export const NOTHING_KNOWN: LiveFact<never> = Object.freeze({ value: undefined, isOld: false, hasFailed: false });

type Read = () => Promise<unknown>;

interface Kept {
  fact: Fact;
  /** By the listener of each screen that shows the fact; the first one's read is run. */
  screens: Map<() => void, Read>;
  shown: LiveFact<unknown>;
  dueAtMs: number;
  /** When the value stops being of now. */
  oldAtMs: number;
  failures: number;
  isReading: boolean;
  /** The window came back while a read from before ran, so another follows it at once. */
  isAskedAgain: boolean;
}

export const factKey = ({ name, repository }: Fact) => JSON.stringify([name, repository]);

/**
 * Every live fact of one window, on one timer. Each fact is read at its own pace, one read at a time, by
 * itself: one that hangs or throws holds up no other. A hidden window reads nothing; shown again, it reads
 * each fact once at once.
 */
export function createLiveFacts() {
  const kept = new Map<string, Kept>();
  let next: CancelDelay | undefined;
  const isShown = () => document.visibilityState === 'visible';

  const show = (one: Kept, shown: Partial<LiveFact<unknown>>) => {
    const after = { ...one.shown, ...shown };
    const { value, isOld, hasFailed } = one.shown;
    if (Object.is(after.value, value) && after.isOld === isOld && after.hasFailed === hasFailed) return;
    one.shown = after;
    for (const tell of one.screens.keys()) tell();
  };

  /** When a fact next needs a look: to be read, or to be called old. */
  const turnAtMs = (one: Kept) => Math.min(one.isReading ? Infinity : one.dueAtMs, one.shown.isOld || one.shown.value === undefined ? Infinity : one.oldAtMs);
  const wait = () => {
    next?.();
    next = undefined;
    if (!isShown()) return;
    const atMs = Math.min(...[...kept.values()].map(turnAtMs));
    if (atMs !== Infinity) next = pollAgain(round, atMs - nowMs());
  };

  const read = async (one: Kept) => {
    one.isReading = true;
    one.isAskedAgain = false;
    const beganAtMs = nowMs();
    const { everyMs } = one.fact;
    let answer: { value: unknown } | null = null;
    try {
      const run = one.screens.values().next().value;
      answer = { value: await run?.() };
    } catch {
      // Told by `hasFailed`: what a failure means is the screen's to say.
    }
    // Of a fact nobody shows any more this reaches nobody: shown again, it starts anew.
    one.isReading = false;
    one.failures = answer ? 0 : one.failures + 1;
    const pauseMs = answer ? everyMs : Math.min(everyMs * 2 ** one.failures, Math.max(everyMs, LONGEST_BACK_OFF_MS));
    one.dueAtMs = one.isAskedAgain ? nowMs() : nowMs() + pauseMs;
    if (answer) one.oldAtMs = beganAtMs + everyMs * PACES_UNTIL_OLD;
    show(one, answer ? { value: answer.value, isOld: one.isAskedAgain, hasFailed: false } : { isOld: one.shown.value !== undefined, hasFailed: true });
    wait();
  };

  const round = () => {
    next?.();
    next = undefined;
    if (!isShown()) return;
    const atMs = nowMs();
    for (const one of kept.values()) {
      if (!one.isReading && one.dueAtMs <= atMs) void read(one);
      if (one.shown.value !== undefined && one.oldAtMs <= atMs) show(one, { isOld: true });
    }
    wait();
  };

  const turned = () => {
    if (!isShown()) return wait();
    for (const one of kept.values()) {
      one.dueAtMs = nowMs();
      one.isAskedAgain = one.isReading;
      if (one.shown.value !== undefined) show(one, { isOld: true });
    }
    round();
  };

  return {
    shown: (key: string): LiveFact<unknown> => kept.get(key)?.shown ?? NOTHING_KNOWN,
    /** Reads `fact` by `run` while `tell` is held; returns its end. */
    hold(fact: Fact, run: Read, tell: () => void): () => void {
      const key = factKey(fact);
      if (kept.size === 0) document.addEventListener('visibilitychange', turned);
      const one = kept.get(key) ?? { fact, screens: new Map(), shown: NOTHING_KNOWN, dueAtMs: nowMs(), oldAtMs: Infinity, failures: 0, isReading: false, isAskedAgain: false };
      one.screens.set(tell, run);
      if (!kept.has(key)) {
        kept.set(key, one);
        if (isShown()) round();
      }
      return () => {
        one.screens.delete(tell);
        if (one.screens.size > 0 || kept.get(key) !== one) return;
        kept.delete(key);
        if (kept.size === 0) document.removeEventListener('visibilitychange', turned);
        wait();
      };
    },
  };
}
