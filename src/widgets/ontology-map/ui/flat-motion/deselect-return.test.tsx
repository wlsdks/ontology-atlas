import { afterEach, describe, expect, it, vi } from "vitest";

import { glideFaults, oneStepFaults, overviewOf, sameFitFaults } from "../../../../../tests/helpers/map-motion/camera-motion-judge";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

/** How far the closing dock has handed its width back to the map when the Escape lands: late, so the resize ends under the deselect's glide. */
const NEARLY_CLOSED_SHARE = 0.85;

const ROOM = "1410x840";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const overview = () => overviewOf(map.dial(), map.canvasWidth());
const pressFirstDomain = () => {
  map.press(map.dial().clusters[0]!.domainId);
  map.settle();
};

describe("on Flat, a deselect fits the free map as it is after the dock changed under a selection", () => {
  it.each([
    { motion: "glides", reducedMotion: false, faultsOf: glideFaults },
    { motion: "lands in one step under reduced motion", reducedMotion: true, faultsOf: oneStepFaults },
  ])("returns to the overview the map loaded with once the dock has closed: it $motion", async ({ reducedMotion, faultsOf }) => {
    map = await openSimulatedMap({ room: ROOM, reducedMotion });
    const loaded = overview();
    map.moveDock(true);
    pressFirstDomain();
    map.moveDock(false);
    const samples = map.recordCamera(() => map.deselect());
    expect([...sameFitFaults(overview(), loaded), ...faultsOf(samples)]).toEqual([]);
  });

  it("glides to the overview the map loaded with while the dock is still closing", async () => {
    map = await openSimulatedMap({ room: ROOM });
    const loaded = overview();
    map.moveDock(true);
    pressFirstDomain();
    let clearedAt = 0;
    const samples = map.recordCamera(() => map.moveDock(false, (share) => {
      if (share < NEARLY_CLOSED_SHARE || map.selected() === null) return;
      clearedAt = map.canvasWidth();
      map.deselect();
    }));
    expect(clearedAt, "the dock was still closing when the selection cleared").toBeLessThan(loaded.canvasWidth);
    expect([...sameFitFaults(overview(), loaded), ...glideFaults(samples)]).toEqual([]);
  });

  it("glides to the overview of the narrower map on a press on bare ground with the dock opened over the selection", async () => {
    map = await openSimulatedMap({ room: ROOM });
    map.moveDock(true);
    const docked = overview();
    map.moveDock(false);
    pressFirstDomain();
    map.moveDock(true);
    const samples = map.recordCamera(() => map.pressGround());
    expect([...sameFitFaults(overview(), docked), ...glideFaults(samples)]).toEqual([]);
  });
});

describe("on Flat, letting go of a selection walked to with the arrow keys returns the view before the first key", () => {
  it.each(["ArrowRight", "ArrowDown", "ArrowLeft"])("from the overview, two steps starting with %s", async (first) => {
    map = await openSimulatedMap({ room: ROOM });
    const loaded = overview();
    map.key(first);
    map.settle();
    map.key("ArrowRight");
    map.settle();
    expect(map.selected(), "the keys selected a concept").not.toBeNull();
    const samples = map.recordCamera(() => map.deselect());
    expect([...sameFitFaults(overview(), loaded), ...glideFaults(samples)]).toEqual([]);
  });
});
