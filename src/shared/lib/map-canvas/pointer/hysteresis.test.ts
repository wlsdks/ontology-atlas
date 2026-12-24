import { describe, expect, it } from "vitest";

import { exceedsHysteresisThreshold } from "./hysteresis";

/** The 7 px of `--map-hysteresis-px`. */
const THRESHOLD_PX = 7;
const DOWN = { x: 100, y: 100 };

describe("exceedsHysteresisThreshold", () => {
  it.each([
    ["exactly 7 px is still a click", 7, 0, false],
    ["just past 7 px is a drag", 7.01, 0, true],
    ["6 by 3 px is 6.7 px, still a click", 6, 3, false],
    ["6 by 6 px is 8.5 px, a drag", 6, 6, true],
    ["8 px left is a drag", -8, 0, true],
    ["8 px up is a drag", 0, -8, true],
  ])("%s", (_, dx, dy, dragged) => {
    expect(exceedsHysteresisThreshold(DOWN, { x: DOWN.x + dx, y: DOWN.y + dy }, THRESHOLD_PX)).toBe(dragged);
  });
});
