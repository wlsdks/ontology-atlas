import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";

import type { LayoutSteps } from "./lifecycle/run-steps-sliced";
import { buildTopologyWorldSteps, type TopologyWorld } from "./topology-world";

/**
 * Runs every step at once and returns the result: the synchronous form of steps that wait for
 * nothing. A step that waits for an answer cannot be drained so, and throws.
 */
function drainSteps<T>(steps: LayoutSteps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (step.value !== undefined) throw new Error("these steps wait for an answer; run them with `runStepsSliced`");
  }
}

/** The arguments of a world build that waits for no layout: everything but the Flat layout source. */
type WorldArgsWithoutLayout = Parameters<typeof buildTopologyWorldSteps> extends [...infer Head, (FlatLayoutSource | null)?] ? Head : never;

/**
 * The world at once, with no Flat layout source: given a dial input, its Flat graph tokens draw
 * the dial instead of a laid-out Flat graph.
 */
export function buildTopologyWorld(...args: WorldArgsWithoutLayout): TopologyWorld {
  return drainSteps(buildTopologyWorldSteps(...args));
}

/** Runs every step at once, waiting for each answer a step asks for. A rejected answer is thrown into the steps. */
async function drainStepsAsync<T>(steps: LayoutSteps<T>): Promise<T> {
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

/** The world with its Flat graph laid out by `flatLayoutSource`, every step run as soon as the answer it waits for comes. */
export function layOutTopologyWorld(...args: Parameters<typeof buildTopologyWorldSteps>): Promise<TopologyWorld> {
  return drainStepsAsync(buildTopologyWorldSteps(...args));
}
