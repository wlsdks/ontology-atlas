import { afterEach, expect, it, vi } from "vitest";

import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

/** Two seconds, past every fade a pointer starts. */
const AFTERGLOW_FRAMES = 120;

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const draw = (frames: number) => {
  for (let i = 0; i < frames; i += 1) map.drawFrame();
};

it("draws nothing once the pointer leaves, on every concept it pointed at", async () => {
  map = await openSimulatedMap({ room: "1410x840" });
  for (const disc of map.dial().discs.filter((d) => d.id?.startsWith("domain:"))) {
    map.paintCalls();
    map.hover(disc);
    draw(AFTERGLOW_FRAMES);
    expect(map.probe().hover!(), `${disc.id} answers the pointer`).toBe(disc.id);
    expect(map.paintCalls(), `${disc.id} under the pointer is drawn`).toBeGreaterThan(0);

    map.leave();
    draw(AFTERGLOW_FRAMES);
    expect(map.probe().hover!(), `${disc.id} is let go`).toBeNull();
    const { lastActive } = map.probe().idleDebug();
    map.paintCalls();
    draw(AFTERGLOW_FRAMES);
    expect(map.paintCalls(), `canvas calls at rest after ${disc.id}`).toBe(0);
    expect(map.probe().idleDebug().lastActive?.t, `the idle gate sleeps after ${disc.id}`).toBe(lastActive?.t);
  }
});
