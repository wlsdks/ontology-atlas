import { afterEach, expect, it, vi } from "vitest";

import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Whether the map stops drawing once `change` is over: two places for one name that each drive it to the other keep it drawing for good. */
const rests = (change: () => void) => {
  change();
  try {
    map.settle();
    return true;
  } catch {
    return false;
  }
};

/** How much taller than the recorded window: at the first two sizes a chosen concept's name once swung between two places on one side of its mark. */
it.each([32, -32, 0])("comes to rest with any concept chosen and once it is let go, in a window of 1410 by 840 and %d px", async (y) => {
  map = await openSimulatedMap({ room: "1410x840" });
  map.resizeWindow({ x: 0, y });
  map.settle();
  const concepts = map.dial().clusters.flatMap((c) => [c.domainId, ...c.capabilityIds]);
  expect(concepts.length).toBeGreaterThan(30);
  const restless = concepts.flatMap((id) => [
    ...(rests(() => map.press(id)) ? [] : [`${id} chosen`]),
    ...(rests(() => map.deselect()) ? [] : [`${id} let go`]),
  ]);
  expect(restless).toEqual([]);
}, 60_000);
