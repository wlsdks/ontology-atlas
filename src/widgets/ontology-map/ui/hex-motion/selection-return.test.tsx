import { afterEach, describe, expect, it, vi } from "vitest";

import { FROZEN_GRAPH } from "../../../../../tests/helpers/map-motion/frozen-graph";
import type { Point } from "../../../../../tests/helpers/map-motion/hex-board-judge";
import { openSimulatedHexBoard, type DrawnBoard } from "../../../../../tests/helpers/map-motion/simulated-hex";

let board: Awaited<ReturnType<typeof openSimulatedHexBoard>>;
afterEach(() => {
  board.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stands = ({ R, offset }: DrawnBoard) => ({ R: Math.round(R * 10) / 10, x: Math.round(offset[0]), y: Math.round(offset[1]) });

/** Zooms in, then presses points from the board's edge inward until a press selects a tile and moves the board. */
function pressTileThatMovesTheBoard(): ReturnType<typeof stands> {
  board.key("+");
  board.key("+");
  board.key("+");
  board.settle();
  const before = stands(board.drawn());
  const { width, height } = board.canvasSize;
  for (let y = 40; y < height - 40; y += 30) {
    for (const x of [width - 30, width - 90, 40]) {
      const at: Point = [x, y];
      if (!board.bareAt(at)) continue;
      if (board.clickAt(at) === null) continue;
      board.settle();
      if (JSON.stringify(stands(board.drawn())) !== JSON.stringify(before)) return before;
      board.key("Escape");
      board.settle();
    }
  }
  throw new Error("no press moved the board");
}

describe("letting go of a selection on the Hex board", () => {
  it("returns the zoomed board to where the selection moved it from", async () => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH });
    const before = pressTileThatMovesTheBoard();
    board.key("Escape");
    board.settle();
    expect(stands(board.drawn())).toEqual(before);
  });

  it("leaves a board the reader moved since where they left it", async () => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH });
    pressTileThatMovesTheBoard();
    board.key("-");
    board.settle();
    const theirs = stands(board.drawn());
    board.key("Escape");
    board.settle();
    expect(stands(board.drawn())).toEqual(theirs);
  });
});

describe("leaving the Hex board for another screen and coming back", () => {
  it("draws the board where it stood from the first frame, and letting go still returns", async () => {
    board = await openSimulatedHexBoard({ graph: FROZEN_GRAPH });
    const before = pressTileThatMovesTheBoard();
    const left = stands(board.drawn());
    expect(stands(await board.awayAndBack())).toEqual(left);
    expect(stands(board.drawn())).toEqual(left);
    board.key("Escape");
    board.settle();
    expect(stands(board.drawn())).toEqual(before);
  });
});
