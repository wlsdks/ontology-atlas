import * as fc from "fast-check";

import type { Point } from "./gesture-trace";

/** Enough to reach each wall and turn of a gesture in under half a minute of browser time. */
const RUNS = 20;

/** Runs and shrinks together; past this the smallest broken path found so far is reported. */
const SEARCH_LIMIT_MS = 60_000;

/** Past `--map-hysteresis-px` (7) with room for rounding: a shorter press is a click, which may open something. */
const SURELY_A_DRAG_PX = 9;

/**
 * Drags along random paths until one breaks `problemsOf`, then shrinks that path and throws with
 * the smallest one and its seed. The seed is fixed per call so one commit always gets one answer;
 * `GESTURE_SEED=<number>` (or `random`) and `GESTURE_RUNS=<n>` search further by hand.
 */
export async function checkRandomPaths(options: {
  name: string;
  seed: number;
  /** Farthest offset from the press point on either axis, CSS pixels. */
  reachPx: number;
  /** Paths to try, for a gesture whose map takes long to rest between two. */
  runs?: number;
  problemsOf: (offsets: readonly Point[]) => Promise<string[]>;
}): Promise<void> {
  const { name, reachPx, problemsOf } = options;
  const asked = process.env.GESTURE_SEED;
  const seed = asked === "random" ? Date.now() % 2 ** 31 : Number(asked ?? options.seed);
  const numRuns = Number(process.env.GESTURE_RUNS ?? options.runs ?? RUNS);
  const offset = fc.integer({ min: -reachPx, max: reachPx });
  const paths = fc
    .array(fc.record({ x: offset, y: offset }), { minLength: 1, maxLength: 4 })
    .filter((path) => path.some(({ x, y }) => Math.hypot(x, y) > SURELY_A_DRAG_PX));
  console.log(`[gesture-kit] ${name}: seed ${seed}, ${numRuns} random paths`);
  let problems: string[] = [];
  let result: fc.RunDetails<[Point[]]> | undefined;
  await fc.assert(
    fc.asyncProperty(paths, async (path) => {
      const found = await problemsOf(path);
      if (found.length > 0) problems = found;
      return found.length === 0;
    }),
    {
      seed,
      numRuns,
      // The report below replaces fast-check's own: it names the gesture, the shrunk path and the seed.
      noDefaultPlugins: true,
      plugins: [() => ({ onAllRunsComplete: (details) => void (result = details) }), fc.interruptAfterTimeLimit(SEARCH_LIMIT_MS)],
    },
  );
  if (!result) throw new Error(`${name}: fast-check finished without reporting its run`);
  if (!result.failed) {
    if (result.numRuns < numRuns) console.log(`[gesture-kit] ${name}: time ran out after ${result.numRuns} of ${numRuns} paths`);
    return;
  }
  const shrunk = JSON.stringify(result.counterexample?.[0] ?? null);
  throw new Error(
    `${name}: a random path breaks the gesture after ${result.numRuns} runs and ${result.numShrinks} shrinks.\n` +
      `Shrunk path (offsets from the press): ${shrunk}\nReplay with GESTURE_SEED=${seed}\n${problems.join("\n") || String(result.errorInstance)}`,
  );
}
