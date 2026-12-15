import type { LayoutSteps } from "./lifecycle/run-steps-sliced";
import { buildTopologyWorldSteps, type TopologyWorld } from "./topology-world";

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
