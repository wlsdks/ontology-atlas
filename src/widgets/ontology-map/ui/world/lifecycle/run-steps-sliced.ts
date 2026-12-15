import { yieldToFrame } from "@/shared/lib/scheduling/yield-to-frame";

/**
 * A computation cut into steps: each bare `yield` is a point where a driver may give the browser a
 * turn, and a yielded promise is an answer the computation waits for, handed back by the driver.
 */
export type LayoutSteps<T> = Generator<void | Promise<unknown>, T, unknown>;

/** Waits for `answer` inside steps: `const reply = yield* awaitStep(source(request))`. */
export function* awaitStep<T>(answer: Promise<T>): LayoutSteps<T> {
  return (yield answer) as T;
}

/**
 * Runs every step at once and returns the result: the synchronous form of steps that wait for
 * nothing. A step that waits for an answer cannot be drained so, and throws.
 */
export function drainSteps<T>(steps: LayoutSteps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (step.value !== undefined) throw new Error("these steps wait for an answer; run them with `drainStepsAsync` or `runStepsSliced`");
  }
}

/** Runs every step at once, waiting for each answer a step asks for. A rejected answer is thrown into the steps. */
export async function drainStepsAsync<T>(steps: LayoutSteps<T>): Promise<T> {
  let step = steps.next();
  for (;;) {
    if (step.done) return step.value;
    if (step.value === undefined) {
      step = steps.next();
      continue;
    }
    let answer: unknown;
    try {
      answer = await step.value;
    } catch (error) {
      step = steps.throw(error);
      continue;
    }
    step = steps.next(answer);
  }
}

/** Slice length on the main thread, decision 1 of `docs/specs/2026-11-20-performance-strategy.md`. */
export const WORLD_SLICE_MS = 8;

export interface RunStepsOptions {
  budgetMs?: number;
  /** Injected by tests; the browser's clock and `yieldToFrame` otherwise. */
  now?: () => number;
  yieldNow?: () => Promise<void>;
}

/**
 * Steps `steps` on the calling thread, the first slice at once, giving the browser a turn whenever a
 * slice has run `budgetMs`. A step that yields a promise ends its slice; the next slice starts with
 * the answer, or with the rejection thrown into the steps. A throw in the first slice reaches the
 * caller, a later one `onError`.
 * Contract: `onDone` and `onError` each run at most once, and neither after the returned cancel; both
 * run only when `onDone` itself throws after the first slice, its throw reaching `onError`.
 */
export function runStepsSliced<T>(
  steps: LayoutSteps<T>,
  onDone: (value: T) => void,
  onError: (error: unknown) => void,
  { budgetMs = WORLD_SLICE_MS, now = () => performance.now(), yieldNow = yieldToFrame }: RunStepsOptions = {},
): () => void {
  let cancelled = false;
  const fail = (error: unknown): void => {
    if (!cancelled) onError(error);
  };
  const slice = (resume: () => IteratorResult<void | Promise<unknown>, T>): void => {
    if (cancelled) return;
    const start = now();
    let step = resume();
    for (;;) {
      if (step.done) {
        onDone(step.value);
        return;
      }
      if (step.value !== undefined) {
        step.value.then(
          (answer) => sliceLater(() => steps.next(answer)),
          (error: unknown) => sliceLater(() => steps.throw(error)),
        );
        return;
      }
      if (now() - start >= budgetMs) {
        void yieldNow().then(() => slice(() => steps.next())).catch(fail);
        return;
      }
      step = steps.next();
    }
  };
  // A slice resumed by an answer runs outside the caller's stack, so its throw goes to `onError`.
  const sliceLater = (resume: () => IteratorResult<void | Promise<unknown>, T>): void => {
    try {
      slice(resume);
    } catch (error) {
      fail(error);
    }
  };
  slice(() => steps.next());
  return () => {
    cancelled = true;
  };
}
