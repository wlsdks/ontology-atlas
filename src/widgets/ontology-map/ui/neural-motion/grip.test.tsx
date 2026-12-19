import { afterEach, describe, expect, it, vi } from "vitest";

import { holdsStill, noJumpAtBoundary } from "../../../../../tests/e2e/gesture-kit/frame-invariants";
import { neuralTurnProblems, panProblems } from "../../../../../tests/e2e/gesture-kit/gesture-checks";
import { joinRecordings, REST_STEP } from "../../../../../tests/e2e/gesture-kit/gesture-stage";
import { dragTrace, FLICK, MOUSE_60, PRESS_HOLD_RELEASE, TRACKPAD_120, type HandProfile, type Point } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import { panGains, turnGains } from "../../../../../tests/e2e/gesture-kit/hand-gains";
import { axisChange, MAP_AXES, readAtlasMapPose } from "../../../../../tests/e2e/gesture-kit/map-pose";
import { checkRandomPaths } from "../../../../../tests/e2e/gesture-kit/random-paths";
import { changeOver, partsReachTheWhole, returnsToStart, stepCountsAgree } from "../../../../../tests/e2e/gesture-kit/run-relations";
import { busyHubMapGraph } from "../../../../../tests/helpers/map-motion/frozen-graph";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

/**
 * Over the dome a drag turns it; on the black ground outside a drag pans the map. Turning and panning
 * look alike on screen, so both are read from the pose of every drawn frame, never from its pixels.
 */

const PROFILES = Object.entries({ TRACKPAD_120, MOUSE_60, FLICK, PRESS_HOLD_RELEASE });
const CAMERA_AXES = ["x", "y", "scale"] as const;

let map: SimulatedMap;
let stage: ReturnType<SimulatedMap["stage"]>;
const open = async (reducedMotion = false) => {
  map = await openSimulatedMap({ room: "1410x840", graph: busyHubMapGraph(), neural: true, reducedMotion });
  stage = map.stage();
};
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const drag = (zone: "grab" | "move", by: Point, profile: HandProfile = PRESS_HOLD_RELEASE, steps?: number) =>
  stage.play(dragTrace(map.onPage(map.gripGround(zone)), [by], profile, steps));
/** One short pan outside the dome, so the camera stands where the hand put it and not on the fit. */
const leaveTheFit = async () => expect(panProblems(await drag("move", { x: -60, y: 40 }))).toEqual([]);
/** Seven turns one way, a little more than once round. */
async function turnOnceRound() {
  const turns = [];
  for (let turn = 0; turn < 7; turn += 1) turns.push(await drag("grab", { x: 120, y: 0 }));
  const round = joinRecordings(turns);
  expect(Math.abs(changeOver(round, "yaw")), "seven turns go once round").toBeGreaterThan(2 * Math.PI);
  return round;
}
/** Presses the concept furthest right, which a turn carries across the whole map; its panel opens. */
const selectRightmost = () => {
  const { id } = map.probe().nodes().filter((n) => !n.hidden).reduce((right, n) => (n.x > right.x ? n : right));
  map.press(id);
  map.settle();
};
const zoomIn = () => {
  for (let i = 0; i < 2; i += 1) map.key("+");
  map.settle();
};
const closePanel = () => stage.record(async () => map.deselect());

describe("Neural under the hand, nothing selected", () => {
  it("pans with a drag outside the dome on every frame and never turns", async () => {
    await open();
    for (const [name, profile] of PROFILES) {
      const pan = await drag("move", { x: 112, y: 72 }, profile);
      expect(panProblems(pan), name).toEqual([]);
      expect(Math.hypot(changeOver(pan, "x"), changeOver(pan, "y")), `${name}: the map went at least as far as the hand`).toBeGreaterThan(130);
      expect(panProblems(await drag("move", { x: -112, y: -72 }, profile)), `${name} back`).toEqual([]);
    }
  });

  it("turns with a drag over the dome on every frame and never moves the map", async () => {
    await open();
    await leaveTheFit();
    for (const [name, profile] of PROFILES) {
      const turn = await drag("grab", { x: 112, y: 0 }, profile);
      expect(neuralTurnProblems(turn), name).toEqual([]);
      expect(changeOver(turn, "yaw"), `${name}: 112 px is at least 0.8 rad`).toBeGreaterThan(0.8);
    }
  });

  it("holds the zoom of the untouched fit through a turn, its coast and the next drag", async () => {
    await open();
    const turns = [await drag("grab", { x: 150, y: 0 }, TRACKPAD_120), await drag("grab", { x: 150, y: 0 }), await drag("grab", { x: -220, y: 0 }, FLICK)];
    for (const [index, turn] of turns.entries()) expect(neuralTurnProblems(turn), `turn ${index + 1}`).toEqual([]);
    expect(holdsStill(joinRecordings(turns), CAMERA_AXES)).toEqual([]);
  });

  it("undoes, splits and repeats a turn in any number of steps to the same pose", async () => {
    await open();
    await leaveTheFit();
    const turn = (x: number, steps?: number) => drag("grab", { x, y: 0 }, PRESS_HOLD_RELEASE, steps);
    const whole = await turn(160);
    expect(returnsToStart([whole, await turn(-160)], ["yaw", "pitch"])).toEqual([]);
    expect(partsReachTheWhole(whole, [await turn(80), await turn(80)], ["yaw", "pitch"])).toEqual([]);
    await turn(-160);
    const bySteps = new Map<number, Awaited<ReturnType<typeof turn>>>();
    for (const steps of [4, 8, 32]) {
      bySteps.set(steps, await turn(160, steps));
      await turn(-160);
    }
    expect(stepCountsAgree(bySteps, ["yaw", "pitch"])).toEqual([]);
  });

  it("never jumps, drifts or keeps turning along random paths over the dome", async () => {
    await open();
    await leaveTheFit();
    await checkRandomPaths({
      name: "Neural turn",
      seed: 20261218,
      reachPx: 160,
      problemsOf: async (offsets) => neuralTurnProblems(await stage.play(dragTrace(map.onPage(map.gripGround("grab")), offsets, TRACKPAD_120, 10))),
    });
  });

  it("names the dome's edge by its cursor, and a drag across that edge keeps what it grabbed", async () => {
    await open();
    await leaveTheFit();
    const { grip } = map.dome()!;
    const { x, y } = map.probe().camera()!;
    const limits = map.probe().panLimits!()!;
    expect(x > limits.minX && x < limits.maxX && y > limits.minY && y < limits.maxY, "the camera rests inside its limits").toBe(true);
    const margin = 20;
    const at = (degrees: number, off: number): Point => {
      const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      const edge = 1 / Math.hypot(cos / grip.halfWidth, sin / grip.halfHeight);
      return { x: grip.x + cos * (edge + off), y: grip.y + sin * (edge + off) };
    };
    const bare = ({ x, y }: Point) => map.probe().nodeAt!(x, y) === null;
    const rims = Array.from({ length: 24 }, (_, i) => i * 15).filter((degrees) => [-margin, -2, 2, margin].every((off) => bare(at(degrees, off))));
    expect(rims.length, "places to cross the edge").toBeGreaterThan(0);
    for (const degrees of rims) expect([map.cursorAt(at(degrees, -2)), map.cursorAt(at(degrees, 2))], `2 px inside and outside at ${degrees} degrees`).toEqual(["grab", "move"]);

    const degrees = rims[0]!;
    const [inside, outside] = [map.onPage(at(degrees, -margin)), map.onPage(at(degrees, margin))];
    const outward = { x: (outside.x - inside.x) * 2, y: (outside.y - inside.y) * 2 };
    const inward = { x: -outward.x, y: -outward.y };
    const middle = map.onPage(grip);
    const isInside = (p: Point) => Math.hypot((p.x - middle.x) / grip.halfWidth, (p.y - middle.y) / grip.halfHeight) < 1;
    const turn = await stage.play(dragTrace(inside, [outward], PRESS_HOLD_RELEASE));
    expect([...neuralTurnProblems(turn), ...noJumpAtBoundary(turn, { yaw: turnGains().yaw }, isInside)], "from the dome outwards").toEqual([]);
    await stage.play(dragTrace(inside, [inward], PRESS_HOLD_RELEASE));
    const pan = await stage.play(dragTrace(outside, [inward], PRESS_HOLD_RELEASE));
    expect([...panProblems(pan), ...noJumpAtBoundary(pan, panGains(), isInside)], "from the ground inwards").toEqual([]);
  });
});

it("selected on a turned cloud, refits it into the area the panel leaves, where a further eighth of a turn keeps every cell", async () => {
  await open();
  const eighth = Math.PI / 4 / turnGains().yaw!.perPx;
  await drag("grab", { x: eighth, y: 0 });
  selectRightmost();
  const turn = await drag("grab", { x: eighth, y: 0 });
  expect(neuralTurnProblems(turn)).toEqual([]);
  expect(changeOver(turn, "yaw"), "the angle the hand asked for").toBeCloseTo(Math.PI / 4, 2);
  const panel = map.covers().find(({ what }) => what === "topology-node-popover-positioner")!.box;
  const toolbar = map.covers().find(({ what }) => what === "topology-top-toolbar")!.box;
  const { height } = map.probe().camera()!;
  expect(map.probe().nodes().filter((n) => !n.hidden && (n.x < 0 || n.x > panel.minX || n.y < toolbar.maxY || n.y > height)).map((n) => n.id)).toEqual([]);
});

describe.each([{ motion: "full", reduced: false }, { motion: "reduced", reduced: true }])("Neural with a concept selected, $motion motion", ({ reduced }) => {
  it("turns once round where the selection put it, every concept on the canvas", async () => {
    await open(reduced);
    selectRightmost();
    const round = await turnOnceRound();
    expect(holdsStill(round, CAMERA_AXES)).toEqual([]);
    const { width, height } = map.probe().camera()!;
    const off = round.frames.flatMap(({ pose }) => Object.entries(pose.nodes).filter(([, [x, y]]) => !(x >= 0 && x <= width && y >= 0 && y <= height)).map(([id]) => id));
    expect([...new Set(off)]).toEqual([]);
  });

  it("zoomed in and panned, letting go of the pan or of a turn never moves the map, and closing the panel leaves it there", async () => {
    await open(reduced);
    selectRightmost();
    zoomIn();
    expect(panProblems(await drag("move", { x: -20, y: 10 })), "the pan").toEqual([]);
    expect(holdsStill(await turnOnceRound(), CAMERA_AXES), "the turns after it").toEqual([]);
    expect(holdsStill(await closePanel(), MAP_AXES), "closing the panel").toEqual([]);
  });

  it("turned at the fit, closing the panel returns the camera to the fit the map opened with", async () => {
    await open(reduced);
    const opened = readAtlasMapPose()!;
    selectRightmost();
    expect(CAMERA_AXES.some((axis) => Math.abs(axisChange(opened, readAtlasMapPose()!, axis)) > REST_STEP[axis]), "the selection moved the camera").toBe(true);
    await drag("grab", { x: 240, y: 0 });
    const { pose } = (await closePanel()).frames.at(-1)!;
    for (const axis of CAMERA_AXES) expect(Math.abs(axisChange(opened, pose, axis)), axis).toBeLessThan(REST_STEP[axis]);
  });
});
