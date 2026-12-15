import type { DialModel } from "../dial/dial-shapes";
import type { FlatGraphFrame, FlatGraphLayoutTokens } from "./flat-graph-shapes";
import { drainSteps, layoutFlatGraphSteps, type FittedLayout, type RememberedPins } from "./layout";

/** The TypeScript layout run to its end in one call, as its own tests and the Rust parity check read it. */
export function layoutFlatGraph(model: DialModel, order: readonly string[], tokens: FlatGraphLayoutTokens, pins: RememberedPins | null, frame: FlatGraphFrame | null = null): FittedLayout {
  return drainSteps(layoutFlatGraphSteps(model, order, tokens, pins, frame));
}
