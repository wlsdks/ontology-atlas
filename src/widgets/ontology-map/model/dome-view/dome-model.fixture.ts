import type { DomeModel } from './dome-shapes';
import { beginDomeModelBuild } from './model-build';

/** The whole build in one call, its coupling relaxation run to the end, as a test reads it. */
export function buildDomeModel(
  nodes: Parameters<typeof beginDomeModelBuild>[0],
  options?: Parameters<typeof beginDomeModelBuild>[1],
): DomeModel {
  const build = beginDomeModelBuild(nodes, options);
  if (build.step !== null) {
    while (!build.step(Number.POSITIVE_INFINITY)) {
      // step(∞) finishes in one call.
    }
  }
  return build.model;
}
