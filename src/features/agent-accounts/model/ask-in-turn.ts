import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** The link itself waits 20 seconds; this keeps an answer that comes back empty at once from being asked in a loop. */
const ASK_AGAIN_MS = 1_000;

/**
 * Asks about each key in order, one at a time, since the app runs one question at a time and promises no order among
 * those that wait. One without an answer yet (`null`) is told as `late` and asked again after the others. Returns the
 * leave: the tool still finishes, and nobody is told.
 */
export function askInTurn<A>(keys: readonly string[], ask: (key: string) => Promise<A | null>, told: (key: string, answer: A | 'late' | 'failed') => void): () => void {
  const waiting = [...keys];
  const late = new Set<string>();
  let left = false;
  let cancel: CancelDelay | undefined;
  const tell = (key: string, answer: A | 'late' | 'failed') => {
    if (left) return;
    told(key, answer);
    next();
  };
  const next = () => {
    const key = waiting.shift();
    if (key === undefined) return;
    const go = () =>
      void ask(key).then(
        (answer) => {
          if (answer === null) {
            late.add(key);
            waiting.push(key);
          }
          tell(key, answer ?? 'late');
        },
        () => tell(key, 'failed'),
      );
    if (late.has(key)) cancel = pollAgain(go, ASK_AGAIN_MS);
    else go();
  };
  next();
  return () => {
    left = true;
    cancel?.();
  };
}
