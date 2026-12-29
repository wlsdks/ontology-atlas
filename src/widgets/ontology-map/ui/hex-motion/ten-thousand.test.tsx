import { afterEach, describe, expect, it, vi } from "vitest";

import { askedZoom, hexPanProblems, wheelZoomProblems } from "../../../../../tests/e2e/gesture-kit/gesture-checks";
import { dragTrace, MOUSE_60, wheelTrace } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { changeOver, returnsToStart } from "../../../../../tests/e2e/gesture-kit/run-relations";
import { synthesizedGraph } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { plateOverlaps } from "../../../../../tests/helpers/map-motion/hex-board-judge";
import { openSimulatedHexBoard } from "../../../../../tests/helpers/map-motion/simulated-hex";

const GRAPH = synthesizedGraph(10_000);

/** Around the middle of the board and back to it. */
const PAN_PATH = [{ x: 160, y: 0 }, { x: 0, y: 120 }, { x: -160, y: 0 }, { x: 0, y: -120 }, { x: 0, y: 0 }];
const ZOOM_TICK = -20;
const WHEEL_BURST = Array<number>(10).fill(50);
/** Each band of the board by the cell size that opens it, and whether it draws a region as one slab. */
const BANDS = [
  { name: "rest", band: "regions", R: 0, slabs: true },
  { name: "floors", band: "regions", R: 15, slabs: false },
  { name: "tiles", band: "tiles", R: 36, slabs: false },
  { name: "names", band: "names", R: 56, slabs: false },
] as const;

let board: Awaited<ReturnType<typeof openSimulatedHexBoard>>;
afterEach(() => {
  board.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Stage = ReturnType<typeof board.cameraStage>;

/** Wheel ticks over the middle of the board, judged on every frame. */
async function wheel(stage: Stage, ticks: readonly number[]) {
  const zoom = await stage.play(wheelTrace(board.middle, ticks));
  const { pitch, pivotY } = board.relief();
  const y = board.middle.y - board.top;
  const ground = { x: board.middle.x - board.left, y: (y - pivotY) / Math.cos(pitch) + pivotY };
  expect(wheelZoomProblems(zoom, ground), `${ticks.length} ticks of ${ticks[0]} px`).toEqual([]);
  expect(changeOver(zoom, "scale"), "what the ticks add up to").toBeCloseTo(askedZoom(ticks), 3);
  board.settle();
  return zoom;
}

async function zoomTo(stage: Stage, R: number) {
  const away = Math.log(R / board.drawn().R);
  await wheel(stage, Array<number>(Math.ceil(away / askedZoom([ZOOM_TICK]))).fill(ZOOM_TICK));
}

const listed = (kind: string) => [...board.board.querySelectorAll<HTMLElement>(`[data-hex-kind="${kind}"]`)];

describe.each([{ at: "top-down", relief: false }, { at: "in relief", relief: true }])("the Hex board at 10,000 concepts, $at", ({ relief }) => {
  it.each(BANDS)("pans at $name under the hand with one gradient a frame, its plates apart and only the tiles in view drawn", async ({ band, R, slabs }) => {
    board = await openSimulatedHexBoard({ graph: GRAPH, relief, reducedMotion: true });
    const stage = board.cameraStage();
    if (R) await zoomTo(stage, R);
    expect(board.drawn()).toMatchObject({ band, slabs });
    if (band === "regions") expect(plateOverlaps([...board.board.querySelectorAll<HTMLElement>("[data-hex-id][data-plate-box]")].map((tile) => ({ id: tile.dataset.hexId!, box: tile.dataset.plateBox! })))).toEqual([]);
    const gradients: number[] = [];
    const shares: number[] = [];
    board.gradientsMade();
    const pan = await stage.play(dragTrace(board.middle, PAN_PATH, MOUSE_60), () => {
      gradients.push(board.gradientsMade());
      const { drawnTiles, tiles } = board.drawn();
      shares.push(drawnTiles / tiles);
    });
    expect([...hexPanProblems(pan), ...returnsToStart([pan], ["x", "y"])]).toEqual([]);
    expect(Math.max(...gradients), "gradients made in one frame").toBe(1);
    if (band !== "regions") expect(Math.max(...shares), "share of the tiles drawn").toBeLessThan(0.25);
  });

  it.each([{ at: "rest", R: 0 }, { at: "R 15", R: 15 }])("names the tile under the pointer at $at reading no layout past the pointer's own place, and zooms out as far as in", async ({ R }) => {
    board = await openSimulatedHexBoard({ graph: GRAPH, relief, reducedMotion: true });
    const stage = board.cameraStage();
    if (R) await zoomTo(stage, R);
    const marks = listed("capability").map((tile) => tile.dataset.mark!.split(",").map(Number) as [number, number, number]);
    const targets: [number, number][] = [];
    for (const [x, y] of marks) if (targets.length < 8 && board.bareAt([x, y]) && targets.every(([tx, ty]) => Math.hypot(tx - x, ty - y) > 90)) targets.push([x, y]);
    expect(targets).toHaveLength(8);
    const before = board.boxReads();
    let moves = 0;
    let from: [number, number] = [targets[0]![0] + 40, targets[0]![1] + 40];
    for (const to of targets) {
      for (let i = 1; i <= 6; i += 1) {
        board.hover([from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6]);
        board.drawFrame();
        moves += 1;
      }
      expect(board.byTestId("hex-board-tooltip").hidden, `the tile at ${to.join(",")} is named`).toBe(false);
      from = to;
    }
    expect(board.boxReads() - before, `layout reads over ${moves} moves`).toBeLessThanOrEqual(moves * 2);
    const inwards = await wheel(stage, WHEEL_BURST.map((tick) => -tick));
    expect(returnsToStart([inwards, await wheel(stage, WHEEL_BURST)], ["x", "y", "scale"])).toEqual([]);
  });
});
