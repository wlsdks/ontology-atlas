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
});

/** The disc of the second choice may stand aside for the name of the first, and its lines' edge tags are still in place from the first. */
it("comes to rest with one concept chosen straight after another, none let go between", async () => {
  map = await openSimulatedMap({ room: "1410x840" });
  const home = map.dial().discs.filter((d) => d.id?.startsWith("capability:") === true);
  const restless: string[] = [];
  let pairs = 0;
  for (const a of home) {
    const apart = (d: (typeof home)[number]) => Math.hypot(d.x - a.x, d.y - a.y);
    for (const b of home.filter((d) => d !== a).sort((p, q) => apart(p) - apart(q)).slice(0, 3)) {
      map.press(a.id!);
      map.settle();
      if (map.dial().discs.some((d) => d.id === b.id)) {
        pairs += 1;
        if (!rests(() => map.press(b.id!))) restless.push(`${a.id} then ${b.id}`);
      }
      map.deselect();
      map.settle();
    }
  }
  expect(pairs).toBeGreaterThan(80);
  expect(restless).toEqual([]);
});

it("takes the same camera for a concept chosen, let go and chosen again", async () => {
  map = await openSimulatedMap({ room: "1410x840" });
  const camera = (id: string) => {
    map.press(id);
    map.settle();
    const { x, y, scale } = map.probe().camera()!;
    map.deselect();
    map.settle();
    return [x, y, scale].map((n) => n.toFixed(3)).join(" ");
  };
  const ids = map.dial().clusters.flatMap((c) => c.capabilityIds);
  expect(ids.length).toBeGreaterThan(30);
  expect(ids.flatMap((id) => {
    const [first, again] = [camera(id), camera(id)];
    return first === again ? [] : [`${id}: ${first}, then ${again}`];
  })).toEqual([]);
});
