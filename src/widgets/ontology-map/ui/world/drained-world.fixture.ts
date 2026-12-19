import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import { askFlatLayout } from "@/tests/helpers/flat-layout";
import { mapModelOf } from "@/tests/helpers/map-model";
import { radialLayoutOf } from "@/tests/helpers/radial-layouts";

import type { RadialLayoutSource } from "../../model/layout/layout";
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

type WorldArgs = Parameters<typeof buildTopologyWorldSteps>;
/** What a world is built of and how it is drawn, whoever lays it out. */
type DrawnWorldArgs = [nodes: WorldArgs[0], edges: WorldArgs[1], tokens: WorldArgs[2], structure?: WorldArgs[3], dialInput?: WorldArgs[4], placeDial?: WorldArgs[5]];

/** The world at once, as the app's Rust code lays it out. */
export function buildTopologyWorld(...[nodes, edges, tokens, structure, dialInput, placeDial, radialLayoutSource = radialLayoutOf]: [...DrawnWorldArgs, RadialLayoutSource?]): TopologyWorld {
  return drainSteps(buildTopologyWorldSteps(nodes, edges, tokens, structure, dialInput, placeDial, askFlatLayout, mapModelOf, radialLayoutSource));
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
export function layOutTopologyWorld(...[nodes, edges, tokens, structure, dialInput, placeDial, flatLayoutSource]: [...DrawnWorldArgs, FlatLayoutSource?]): Promise<TopologyWorld> {
  return drainStepsAsync(buildTopologyWorldSteps(nodes, edges, tokens, structure, dialInput, placeDial, flatLayoutSource, mapModelOf, radialLayoutOf));
}
