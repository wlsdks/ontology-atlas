import { afterEach, describe, expect, it, vi } from "vitest";

import type { CameraSample } from "../../../../../tests/helpers/map-motion/camera-motion-judge";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

const ROOM = "1410x840";
const DOMAIN = "domain:agent-access";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stand = () => {
  const { x, y, scale } = map.probe().camera()!;
  return { x, y, zoom: scale };
};
/** The frames whose camera is not `at`: a map that came back as it was left has none. */
const strayed = (frames: readonly CameraSample[], at: { x: number; y: number; zoom: number }) =>
  frames.filter((f) => Math.hypot(f.x - at.x, f.y - at.y) * at.zoom > 0.5 || Math.abs(f.zoom / at.zoom - 1) > 1e-3);

describe.each([["Flat", false], ["Neural", true]] as const)("leaving %s for another screen and coming back", (_, neural) => {
  it("draws the camera the person left from the first frame", async () => {
    map = await openSimulatedMap({ room: ROOM, neural });
    map.key("+");
    map.key("+");
    map.settle();
    const left = stand();
    expect(strayed(await map.awayAndBack(), left)).toEqual([]);
  });

  it("draws the selection where it stood from the first frame, and letting go of it still returns the view before it", async () => {
    map = await openSimulatedMap({ room: ROOM, neural });
    const before = stand();
    map.press(neural ? map.probe().nodes().find((n) => !n.hidden && n.x > map.canvasWidth() * 0.6)!.id : DOMAIN);
    map.settle();
    const left = stand();
    expect(left).not.toEqual(before);
    expect(strayed(await map.awayAndBack(), left)).toEqual([]);
    map.deselect();
    map.settle();
    expect(strayed([{ t: 0, ...stand() }], before)).toEqual([]);
  });
});

describe("coming back to Flat", () => {
  it("fits the overview again when the person left it at rest and the window has grown since", async () => {
    map = await openSimulatedMap({ room: ROOM });
    const small = stand();
    map.resizeWindow({ x: 200, y: 60 });
    map.settle();
    const large = stand();
    expect(large.zoom).toBeGreaterThan(small.zoom);
    map.resizeWindow({ x: -200, y: -60 });
    map.settle();
    await map.awayAndBack(() => map.resizeWindow({ x: 200, y: 60 }));
    expect(strayed([{ t: 0, ...stand() }], large)).toEqual([]);
  });
});
