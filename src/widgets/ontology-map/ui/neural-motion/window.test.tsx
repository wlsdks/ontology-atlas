import { afterEach, describe, expect, it, vi } from "vitest";

import { holdsStill } from "../../../../../tests/e2e/gesture-kit/frame-invariants";
import type { GestureRecording } from "../../../../../tests/e2e/gesture-kit/gesture-stage";
import { dragTrace, PRESS_HOLD_RELEASE } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { MAP_AXES } from "../../../../../tests/e2e/gesture-kit/map-pose";
import { changeOver } from "../../../../../tests/e2e/gesture-kit/run-relations";
import { busyHubMapGraph, smallCloudMapGraph } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

/** What a window that changes size does to Neural, read from the pose of every frame drawn at the new size. */

/** 12 px narrower: too little to ask for a new framing. */
const NARROWER = { x: -12, y: 0 };
/** By a third, from 1410 by 840 to 940 by 660. */
const SHRUNK = { x: -470, y: -180 };

let map: SimulatedMap;
let stage: ReturnType<SimulatedMap["stage"]>;
const open = async (graph = busyHubMapGraph(), reducedMotion = false) => {
  map = await openSimulatedMap({ room: "1410x840", graph, neural: true, reducedMotion });
  stage = map.stage();
};
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const drag = (zone: "grab" | "move", x: number) => stage.play(dragTrace(map.onPage(map.gripGround(zone)), [{ x, y: 0 }], PRESS_HOLD_RELEASE));
const turn = async (x: number) => expect(Math.abs(changeOver(await drag("grab", x), "yaw")), "the cloud turned").toBeGreaterThan(0.5);
const panLeftToTheLimit = async () => {
  for (let pan = 0; pan < 4; pan += 1) await drag("move", -300);
};
const select = (by: (a: { x: number }, b: { x: number }) => number) => {
  map.press(map.probe().nodes().filter((n) => !n.hidden).toSorted(by)[0]!.id);
  map.settle();
};
const selectRightmost = () => select((a, b) => b.x - a.x);
const deselect = () => {
  map.deselect();
  map.settle();
};
const zoomIn = () => {
  for (let i = 0; i < 2; i += 1) map.key("+");
  map.settle();
};
/** The frames drawn at the window's new size, from its first until the map rests. */
async function resize(by: { x: number; y: number }): Promise<GestureRecording> {
  const { width, height } = map.probe().camera()!;
  const recording = await stage.record(async () => map.resizeWindow(by));
  expect(map.probe().camera(), "the map took the new size").toMatchObject({ width: width + by.x, height: height + by.y });
  const before = recording.frames[0]!.pose.nodes;
  const first = recording.frames.findIndex(({ pose }) => Object.entries(pose.nodes).some(([id, [x, y]]) => Math.hypot(x - before[id]![0], y - before[id]![1]) > 1));
  expect(first, "a frame was drawn at the new size").toBeGreaterThan(0);
  return { ...recording, frames: recording.frames.slice(first) };
}
/** The fewest concepts any frame held on the canvas. */
const fewestInView = ({ frames }: GestureRecording) => {
  const { width, height } = map.probe().camera()!;
  return Math.min(...frames.map(({ pose }) => Object.values(pose.nodes).filter(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height).length));
};

describe("a narrower window leaves Neural where it stands", () => {
  it.each([["nothing", false], ["a concept", true]])("turned at the fit with %s selected", async (_, selected) => {
    await open();
    // So wide that the canvas's height bounds the fit: 12 px less width asks for no smaller one.
    await stage.record(async () => map.resizeWindow({ x: 500, y: 0 }));
    const { width } = map.probe().camera()!;
    // In the middle, where no turn brings it under its panel: a concept the panel hides is framed anew.
    if (selected) select((a, b) => Math.abs(a.x - width / 2) - Math.abs(b.x - width / 2));
    await turn(120);
    expect(holdsStill(await resize(NARROWER), MAP_AXES)).toEqual([]);
  });

  it.each([["full", false], ["reduced", true]])("zoomed in, turned and the panel closed, with %s motion, and the agent dock opening slides it by half the room it takes", async (_, reduced) => {
    await open(busyHubMapGraph(), reduced);
    selectRightmost();
    zoomIn();
    await turn(360);
    deselect();
    expect(holdsStill(await resize(NARROWER), MAP_AXES)).toEqual([]);
    const docked = await stage.record(async () => map.moveDock(true));
    expect(holdsStill(docked, MAP_AXES.filter((axis) => axis !== "x")), "the dock opened").toEqual([]);
    expect(Math.abs(changeOver(docked, "x")), "half of what the dock takes").toBeCloseTo((map.canvasWidth() - map.openWidth()) / 2, 1);
  });

  it("panned to its limit and turned", async () => {
    await open();
    map.foldIndex();
    zoomIn();
    await panLeftToTheLimit();
    await turn(120);
    await turn(120);
    const resting = await stage.record(async () => {});
    expect(fewestInView(resting)).toBeGreaterThan(0);
    expect(holdsStill(await resize(NARROWER), MAP_AXES)).toEqual([]);
  });
});

describe("a window that shrinks shows concepts on every frame", () => {
  it.each([["full", false], ["reduced", true]])("after a pan to the limit past a selection, with %s motion", async (_, reduced) => {
    await open(busyHubMapGraph(), reduced);
    selectRightmost();
    zoomIn();
    deselect();
    map.foldIndex();
    await panLeftToTheLimit();
    expect(fewestInView(await resize(SHRUNK))).toBeGreaterThan(0);
  });

  it("with nothing selected, zoomed in and panned to the limit twice", async () => {
    await open();
    map.foldIndex();
    // Twice, since a cloud zoomed in all at once leaves no ground to pan from.
    for (let i = 0; i < 2; i += 1) {
      zoomIn();
      await panLeftToTheLimit();
    }
    expect(fewestInView(await stage.record(async () => {})), "at the limit").toBeGreaterThan(0);
    expect(fewestInView(await resize(SHRUNK)), "in the smaller window").toBeGreaterThan(0);
  });

  it("after a turn and a pan to the limit of a small cloud", async () => {
    await open(smallCloudMapGraph());
    map.foldIndex();
    zoomIn();
    for (let i = 0; i < 3; i += 1) await turn(120);
    await panLeftToTheLimit();
    expect(fewestInView(await stage.record(async () => {})), "at the limit").toBeGreaterThan(0);
    expect(fewestInView(await resize(SHRUNK)), "in the smaller window").toBeGreaterThan(0);
  });
});
