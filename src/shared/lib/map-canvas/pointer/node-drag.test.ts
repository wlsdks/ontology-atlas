import { describe, expect, it } from "vitest";

import { computeGrabOffsetWorld, computePinWorld } from "./node-drag";

describe("node-drag pin math", () => {
  it("keeps the node under the grabbed point: where it was at the grab, then with the pointer 1:1", () => {
    // The node at (100, 50) is grabbed at world (98, 47).
    const offset = computeGrabOffsetWorld(100, 50, 98, 47);
    expect(offset).toEqual({ x: 2, y: 3 });
    expect(computePinWorld(98, 47, offset)).toEqual({ x: 100, y: 50 });
    expect(computePinWorld(138, 37, offset)).toEqual({ x: 140, y: 40 });
  });
});
