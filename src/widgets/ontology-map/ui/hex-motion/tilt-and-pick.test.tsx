import { afterEach, describe, expect, it, vi } from "vitest";

import { hexPanProblems, hexTiltProblems } from "../../../../../tests/e2e/gesture-kit/gesture-checks";
import { dragTrace, MOUSE_60, TRACKPAD_120, withShift, type HandProfile } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { checkRandomPaths } from "../../../../../tests/e2e/gesture-kit/random-paths";
import { partsReachTheWhole, returnsToStart, stepCountsAgree } from "../../../../../tests/e2e/gesture-kit/run-relations";
import { FROZEN_GRAPH } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { pointsOnPrisms, prismAt } from "../../../../../tests/helpers/map-motion/hex-board-judge";
import { openSimulatedHexBoard } from "../../../../../tests/helpers/map-motion/simulated-hex";

const RESTING_TILT = 0.75;
const CLICKS_PER_KIND = 20;

let board: Awaited<ReturnType<typeof openSimulatedHexBoard>>;
afterEach(() => {
  board.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Clicks points on tops and walls; each must choose the prism the last frame drew on top there. */
async function misses(seed: number): Promise<string[]> {
  const points = await pointsOnPrisms(board.faces(), seed, CLICKS_PER_KIND, board.bareAt);
  expect(points).toHaveLength(2 * CLICKS_PER_KIND);
  return points.flatMap((point) => {
    const expected = prismAt(point, board.faces());
    const chosen = board.clickAt(point);
    if (chosen !== null) board.key("Escape");
    board.settle();
    return chosen === expected ? [] : [`${point.map(Math.round).join(",")}: drawn ${expected}, picked ${chosen}`];
  });
}

describe("the Hex board in relief, with reduced motion", () => {
  it("rises in one frame when relief is turned on, and paints nothing more at rest", async () => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH, reducedMotion: true });
    expect(board.relief().pitch).toBe(0);
    board.pressButton("hex-board-relief");
    board.drawFrame();
    expect(board.relief().pitch).toBe(RESTING_TILT);
    board.settle();
    const { frames } = board.relief();
    for (let i = 0; i < 90; i += 1) board.drawFrame();
    expect(board.relief().frames).toBe(frames);
  });

  it.each([["the names band", 20261003, false], ["the regions band", 20261004, true]] as const)("picks the prism drawn under a click in %s", async (_, seed, regions) => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH, relief: true, reducedMotion: true });
    if (regions) board.pressButton("hex-board-regions-only");
    board.settle();
    // The board fits a small window with tiles too small to name.
    for (let press = 0; press < 4 && !regions && board.drawn().band !== "names"; press += 1) {
      board.key("+");
      board.settle();
    }
    expect(board.drawn().band).toBe(regions ? "regions" : "names");
    expect(await misses(seed)).toEqual([]);
  });

  it.each<[string, HandProfile]>([["a trackpad", TRACKPAD_120], ["a mouse", MOUSE_60]])("tilts with a Shift-drag of %s on every frame and comes back where it was", async (_, profile) => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH, relief: true, reducedMotion: true });
    const stage = board.stage();
    const down = await stage.play(withShift(dragTrace(board.middle, [{ x: 0, y: 200 }], profile)));
    expect(hexTiltProblems(down, 0)).toEqual([]);
    expect(board.board.dataset.hexRelief).toBe("off");
    const up = await stage.play(withShift(dragTrace(board.middle, [{ x: 0, y: -200 }], profile)));
    expect(hexTiltProblems(up, RESTING_TILT)).toEqual([]);
    expect(board.board.dataset.hexRelief).toBe("on");
    expect(returnsToStart([down, up], ["x", "y", "scale", "pitch"])).toEqual([]);
  });

  it("keeps the tilted ground under the hand on every frame of a pan, whole, in parts and in any number of steps", async () => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH, relief: true, reducedMotion: true });
    const stage = board.stage();
    const pan = (x: number, y: number, steps?: number) => stage.play(dragTrace(board.middle, [{ x, y }], TRACKPAD_120, steps));
    const whole = await pan(60, -120);
    expect(hexPanProblems(whole)).toEqual([]);
    expect(returnsToStart([whole, await pan(-60, 120)], ["x", "y"])).toEqual([]);
    expect(partsReachTheWhole(whole, [await pan(30, -60), await pan(30, -60)], ["x", "y"])).toEqual([]);
    await pan(-60, 120);
    const bySteps = new Map([[24, whole]]);
    for (const steps of [4, 48]) {
      bySteps.set(steps, await pan(60, -120, steps));
      await pan(-60, 120);
    }
    expect(stepCountsAgree(bySteps, ["x", "y"])).toEqual([]);
  });

  it("keeps the tilted ground under the hand along random paths", async () => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH, relief: true, reducedMotion: true });
    const stage = board.stage();
    await checkRandomPaths({
      name: "Hex pan in relief",
      seed: 20261218,
      reachPx: 160,
      runs: 20,
      problemsOf: async (offsets) => {
        const out = await stage.play(dragTrace(board.middle, offsets, TRACKPAD_120, 8));
        const last = offsets.at(-1)!;
        await stage.play(dragTrace(board.middle, [{ x: -last.x, y: -last.y }], TRACKPAD_120, 8));
        return hexPanProblems(out);
      },
    });
  });
});
