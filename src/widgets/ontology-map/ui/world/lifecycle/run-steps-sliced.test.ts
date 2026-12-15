import { describe, expect, it, vi } from "vitest";

import { awaitStep, runStepsSliced, type LayoutSteps } from "./run-steps-sliced";

/** Steps that wait for `answer` once, then return what it gave plus one. */
function* waitingSteps(answer: Promise<number>): LayoutSteps<number> {
  yield;
  const value = yield* awaitStep(answer);
  return value + 1;
}

/** Lets every settled promise reach the steps. */
const settle = async () => {
  for (let k = 0; k < 4; k += 1) await Promise.resolve();
};

describe("runStepsSliced", () => {
  it("resumes the steps with the answer they waited for and hands their value to onDone once", async () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    runStepsSliced(waitingSteps(Promise.resolve(41)), onDone, onError);
    await settle();
    expect(onDone).toHaveBeenCalledExactlyOnceWith(42);
    expect(onError).not.toHaveBeenCalled();
  });

  it("hands a throw from onDone after the first slice to onError, once", async () => {
    const thrown = new Error("the swap failed");
    const onDone = vi.fn(() => {
      throw thrown;
    });
    const onError = vi.fn();
    runStepsSliced(waitingSteps(Promise.resolve(1)), onDone, onError);
    await settle();
    expect(onDone).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledExactlyOnceWith(thrown);
  });

  it("calls neither onDone nor onError after the returned cancel, whether the answer settles or rejects", async () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    runStepsSliced(waitingSteps(Promise.resolve(1)), onDone, onError)();
    runStepsSliced(waitingSteps(Promise.reject(new Error("refused"))), onDone, onError)();
    await settle();
    expect(onDone).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
