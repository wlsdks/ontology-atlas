import type { DialModel, DialScene } from "../dial/dial-shapes";
import type { FlatGraphFrame, FlatGraphLayoutTokens } from "./flat-graph-shapes";
import { drainSteps, layoutFlatGraphSteps, type FittedLayout, type RememberedPins } from "./layout";
import { buildFlatGraphSceneSteps } from "./scene";

/** The layout run to its end in one call, as a test reads it. */
export function layoutFlatGraph(model: DialModel, order: readonly string[], tokens: FlatGraphLayoutTokens, pins: RememberedPins | null, frame: FlatGraphFrame | null = null): FittedLayout {
  return drainSteps(layoutFlatGraphSteps(model, order, tokens, pins, frame));
}

/** The scene run to its end in one call, as a test reads it. */
export function buildFlatGraphScene(model: DialModel, tokens: FlatGraphLayoutTokens, pins: RememberedPins | null, frame: FlatGraphFrame | null = null): DialScene {
  return drainSteps(buildFlatGraphSceneSteps(model, tokens, pins, frame));
}
