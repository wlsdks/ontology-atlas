import { expect, test } from "@playwright/test";

import {
  coastOnlySlows,
  conceptsRideTheCamera,
  everyValueFinite,
  followsHand,
  holdsStill,
  noJumpAtBoundary,
  noJumpAtRelease,
  settlesWithin,
  stepsWithinInput,
  stillWithoutInput,
} from "./frame-invariants";
import { hexPanProblems, hexTiltProblems, zoomsOneWayAbout } from "./gesture-checks";
import { openGestureInput } from "./gesture-input";
import type { GestureFrame } from "./frame-recorder";
import { joinRecordings, type GestureRecording } from "./gesture-stage";
import { carryTrace, dragTrace, holdTrace, letGoTrace, MOUSE_60, TRACKPAD_120, withShift, wheelTrace } from "./gesture-trace";
import { panGains, tiltGains } from "./hand-gains";
import type { MapPose } from "./map-pose";
import { conceptStaysInHand, sameConceptsDrawn } from "./node-drag-invariants";
import { checkRandomPaths } from "./random-paths";
import { partsReachTheWhole, returnsToStart, stepCountsAgree } from "./run-relations";

/**
 * The kit checked against itself: what the browser does with replayed input, and that each rule
 * passes a faultless pan and names the one fault planted in it. Only the first test opens a page.
 */

const BLANK_PAGE = "http://gesture-kit.localhost/";
const BURST = 40;

test("input replay: an awaited move arrives alone, a burst arrives merged, and the timestamp reaches the event", async ({ page }) => {
  await page.route(BLANK_PAGE, (route) => route.fulfill({ contentType: "text/html", body: '<!doctype html><body style="height:100vh"></body>' }));
  await page.goto(BLANK_PAGE);
  await page.evaluate(() => {
    const host = window as unknown as { moves: { x: number; timeStamp: number; merged: number }[] };
    host.moves = [];
    addEventListener("pointermove", (event) => host.moves.push({ x: event.clientX, timeStamp: event.timeStamp, merged: event.getCoalescedEvents().length }));
  });
  const takeMoves = () => page.evaluate(() => (window as unknown as { moves: { x: number; timeStamp: number; merged: number }[] }).moves.splice(0));
  const input = await openGestureInput(page);
  const move = (x: number, timestampMs: number) => input.send({ atMs: 0, kind: "move", x, y: 50 }, timestampMs);
  const origin = await page.evaluate(() => performance.timeOrigin);
  await move(10, origin);
  await takeMoves();

  for (let index = 0; index < 4; index += 1) await move(20 + index, origin + 5_000 + index * 8);
  const awaited = await takeMoves();
  expect(awaited.map(({ x }) => x)).toEqual([20, 21, 22, 23]);
  awaited.forEach(({ timeStamp }, index) => expect(timeStamp, "epoch time sent is page time read").toBeCloseTo(5_000 + index * 8, 0));

  await Promise.all(Array.from({ length: BURST }, (_, index) => move(100 + index, origin + 6_000 + index)));
  const burst = await takeMoves();
  expect(burst.length, "moves waiting together reach the page as fewer events").toBeLessThan(BURST);
  expect(burst.reduce((sum, { merged }) => sum + merged, 0), "and none is lost from their lists").toBe(BURST);
  expect(burst.at(-1)!.x).toBe(100 + BURST - 1);
});

test.describe("on a screen of two device pixels to one", () => {
  test.use({ deviceScaleFactor: 2 });
  test("input replay: a wheel tick reaches the page with the pixels the trace gave it, Shift included", async ({ page }) => {
    await page.route(BLANK_PAGE, (route) => route.fulfill({ contentType: "text/html", body: '<!doctype html><body style="height:100vh"></body>' }));
    await page.goto(BLANK_PAGE);
    const received = page.evaluate(
      () => new Promise((resolve) => addEventListener("wheel", (event) => resolve({ deltaY: event.deltaY, shiftKey: event.shiftKey }), { once: true, passive: true })),
    );
    const input = await openGestureInput(page);
    await input.send(withShift(wheelTrace({ x: 50, y: 50 }, [-40]))[1]!);
    expect(await received).toEqual({ deltaY: -40, shiftKey: true });
  });
});

const LEAD = 3;
const HELD = 10;
const COAST = 20;
const HAND_STEP = 8;

/** A pan at 1:1: still, then ten held frames of 8 px, a release, and a coast that loses a fifth of its speed each frame. */
function faultlessPan(change: (frames: GestureFrame[]) => void = () => {}): GestureRecording {
  const frames: GestureFrame[] = [];
  let x = 0;
  let pointerX = 100;
  for (let index = 0; index < LEAD + HELD + COAST; index += 1) {
    const held = index >= LEAD && index < LEAD + HELD;
    const released = index === LEAD + HELD;
    const hand = held && index > LEAD ? HAND_STEP : 0;
    pointerX += hand;
    if (held) x -= hand;
    else if (index >= LEAD + HELD) x -= HAND_STEP * 0.8 ** (index - LEAD - HELD);
    frames.push({
      atMs: index * 16,
      pose: { x, y: 0, scale: 1, yaw: 0, pitch: 0, holds: held ? "pan" : "idle", nodes: { "capability:a": [500 - x, 300] } },
      input: { x: hand, y: 0, travelX: hand, travelY: 0, wheel: 0, touched: held || released, held, pointerX, pointerY: 50 },
    });
  }
  change(frames);
  return { frames, handsOffIndex: LEAD + HELD + 1, settledAfterFrames: COAST };
}

/** Moves the map, and all it draws, by `pixels` from one frame on. */
const shift = (frames: GestureFrame[], from: number, pixels: number) => {
  for (const frame of frames.slice(from)) {
    const [nodeX, nodeY] = frame.pose.nodes["capability:a"]!;
    frame.pose = { ...frame.pose, x: frame.pose.x + pixels, nodes: { "capability:a": [nodeX - pixels, nodeY] } };
  }
};
const setPose = (frame: GestureFrame, pose: Partial<MapPose>) => {
  frame.pose = { ...frame.pose, ...pose };
};

const MID_DRAG = LEAD + 5;
const MID_COAST = LEAD + HELD + 6;
const gains = panGains();
const pastRim = (pointer: { x: number }) => pointer.x < 100 + HAND_STEP * 5;

const RULES: { rule: string; check: (pan: GestureRecording) => string[]; fault: string; plant: (frames: GestureFrame[]) => void }[] = [
  { rule: "everyValueFinite", check: everyValueFinite, fault: "a NaN zoom", plant: (frames) => setPose(frames[MID_DRAG]!, { scale: Number.NaN }) },
  { rule: "followsHand", check: (pan) => followsHand(pan, gains), fault: "a frame that stands while the hand moves", plant: (frames) => shift(frames.slice(0, MID_DRAG + 1), MID_DRAG, HAND_STEP) },
  { rule: "followsHand", check: (pan) => followsHand(pan, gains), fault: "a step past the hand", plant: (frames) => shift(frames, MID_DRAG, -3) },
  { rule: "stepsWithinInput", check: (pan) => stepsWithinInput(pan, gains), fault: "an overshoot while held", plant: (frames) => shift(frames, MID_DRAG, -3) },
  { rule: "stillWithoutInput", check: (pan) => stillWithoutInput(pan), fault: "a drift before the press", plant: (frames) => shift(frames, 1, 2) },
  { rule: "holdsStill", check: (pan) => holdsStill(pan, ["scale", "yaw"]), fault: "a turn during a pan", plant: (frames) => setPose(frames[MID_COAST]!, { yaw: 0.02 }) },
  { rule: "noJumpAtRelease", check: (pan) => noJumpAtRelease(pan, gains), fault: "a lurch as the button lifts", plant: (frames) => shift(frames, LEAD + HELD, -6) },
  { rule: "coastOnlySlows", check: (pan) => coastOnlySlows(pan, gains), fault: "a spring that swings back", plant: (frames) => shift(frames, MID_COAST, 5) },
  { rule: "coastOnlySlows", check: (pan) => coastOnlySlows(pan, gains), fault: "a burst of speed", plant: (frames) => shift(frames, MID_COAST, -5) },
  { rule: "noJumpAtBoundary", check: (pan) => noJumpAtBoundary(pan, gains, pastRim), fault: "a lost step at the edge", plant: (frames) => shift(frames, LEAD + 5, HAND_STEP) },
  { rule: "conceptsRideTheCamera", check: conceptsRideTheCamera, fault: "a concept left behind", plant: (frames) => setPose(frames[MID_DRAG]!, { nodes: { "capability:a": [0, 0] } }) },
];

for (const { rule, check, fault, plant } of RULES) {
  test(`${rule} passes a faultless pan and names ${fault}`, () => {
    expect(check(faultlessPan())).toEqual([]);
    expect(check(faultlessPan(plant)).length).toBeGreaterThan(0);
  });
}

const HELD_CONCEPT = "capability:a";

/** A concept taken 8 px late, the press's slack, and then carried 8 px a frame over a still map. */
function faultlessCarry(change: (frames: GestureFrame[]) => void = () => {}): GestureRecording {
  let x = 500;
  const pan = faultlessPan();
  const frames = pan.frames.map((frame, index): GestureFrame => {
    const inHand = frame.input.held && index > LEAD + 1;
    if (inHand) x += frame.input.x;
    return { ...frame, pose: { ...frame.pose, x: 0, holds: inHand ? "node" : "idle", heldNode: inHand ? HELD_CONCEPT : null, nodes: { [HELD_CONCEPT]: [x, 300] } } };
  });
  // Seven pixels, not eight, so the press's slack is spent and not passed.
  frames[LEAD + 1]!.input = { ...frames[LEAD + 1]!.input, x: 7, travelX: 7 };
  change(frames);
  return { ...pan, frames };
}

const CARRY_FAULTS: { fault: string; plant: (frames: GestureFrame[]) => void }[] = [
  { fault: "a concept a pixel behind the hand", plant: (frames) => setPose(frames[MID_DRAG]!, { nodes: { [HELD_CONCEPT]: [499, 300] } }) },
  { fault: "a concept that slips out of the hand", plant: (frames) => setPose(frames[MID_DRAG]!, { holds: "pan", heldNode: null }) },
  { fault: "another concept in the hand", plant: (frames) => setPose(frames[MID_DRAG]!, { heldNode: "capability:b" }) },
  { fault: "a concept that is not drawn", plant: (frames) => setPose(frames[MID_DRAG]!, { nodes: {} }) },
  { fault: "a concept taken late", plant: (frames) => frames.slice(0, MID_DRAG).forEach((frame) => setPose(frame, { holds: "idle", heldNode: null })) },
];

for (const { fault, plant } of CARRY_FAULTS) {
  test(`conceptStaysInHand passes a faultless carry and names ${fault}`, () => {
    expect(conceptStaysInHand(faultlessCarry(), HELD_CONCEPT)).toEqual([]);
    expect(conceptStaysInHand(faultlessCarry(plant), HELD_CONCEPT).length).toBeGreaterThan(0);
  });
}

const TILTED = 0.75;

/** A hand going 8 px up a frame on the Hex board, which stops as it lets go; `poseAt` is the board after so much travel. */
function hexDrag(poseAt: (travel: number, released: boolean) => Partial<MapPose>, change: (frames: GestureFrame[]) => void = () => {}): GestureRecording {
  let travel = 0;
  const still = faultlessPan().frames.slice(0, LEAD + HELD + 3);
  const frames = still.map((frame, index): GestureFrame => {
    const hand = -frame.input.x;
    travel += hand;
    const released = index >= LEAD + HELD;
    return {
      ...frame,
      input: { ...frame.input, x: 0, travelX: 0, y: hand, travelY: Math.abs(hand) },
      pose: { ...frame.pose, x: 0, nodes: {}, holds: "idle", ...poseAt(travel, released) },
    };
  });
  change(frames);
  return { frames, handsOffIndex: LEAD + HELD + 1, settledAfterFrames: 0 };
}

test("hexPanProblems passes a tilted board whose drawn ground follows the hand and names one that follows it as if flat", () => {
  const pan = (shortening: number) => hexDrag((travel, released) => ({ pitch: TILTED, y: -travel / shortening, holds: released ? "idle" : "pan" }));
  expect(hexPanProblems(pan(Math.cos(TILTED)))).toEqual([]);
  expect(hexPanProblems(pan(1))).toContainEqual(expect.stringContaining("y stepped"));
});

const TILT_FAULTS: { fault: string; plant: (frames: GestureFrame[]) => void }[] = [
  { fault: "a camera that moves as the board tilts", plant: (frames) => setPose(frames[MID_DRAG]!, { x: 2 }) },
  { fault: "a frame that stands while the hand moves", plant: (frames) => setPose(frames[MID_DRAG]!, { pitch: frames[MID_DRAG - 1]!.pose.pitch }) },
  { fault: "a press that pans instead", plant: (frames) => frames.slice(LEAD, LEAD + HELD).forEach((frame) => setPose(frame, { holds: "pan" })) },
  { fault: "a board that rests where the hand left it", plant: (frames) => frames.slice(LEAD + HELD).forEach((frame) => setPose(frame, { pitch: 0.2 })) },
];

for (const { fault, plant } of TILT_FAULTS) {
  test(`hexTiltProblems passes a faultless tilt and names ${fault}`, () => {
    const tilt = (change?: (frames: GestureFrame[]) => void) =>
      hexDrag((travel, released) => ({ pitch: released ? TILTED : travel * tiltGains().pitch!.perPx, holds: released ? "idle" : "tilt" }), change);
    expect(hexTiltProblems(tilt(), TILTED)).toEqual([]);
    expect(hexTiltProblems(tilt(plant), TILTED).length).toBeGreaterThan(0);
  });
}

test("sameConceptsDrawn names a concept that appears during a gesture", () => {
  expect(sameConceptsDrawn(faultlessCarry())).toEqual([]);
  const joined = faultlessCarry((frames) => setPose(frames[MID_DRAG]!, { nodes: { ...frames[MID_DRAG]!.pose.nodes, "capability:new": [0, 0] } }));
  expect(sameConceptsDrawn(joined)).toEqual([expect.stringContaining("+capability:new")]);
});

test("zoomsOneWayAbout names a zoom that turns back and one that leaves its anchor", () => {
  const anchor = { x: 120, y: 0 };
  const zoom = (change: (frames: GestureFrame[]) => void = () => {}) => {
    const run = faultlessPan((frames) => {
      frames.forEach((frame, index) => {
        const scale = 1.05 ** index;
        setPose(frame, { scale, x: anchor.x - anchor.x / scale });
      });
      change(frames);
    });
    return zoomsOneWayAbout(run, anchor);
  };
  expect(zoom()).toEqual([]);
  expect(zoom((frames) => setPose(frames[MID_DRAG]!, frames[MID_DRAG - 2]!.pose))).toEqual([expect.stringContaining("turned back")]);
  expect(zoom((frames) => setPose(frames[MID_DRAG]!, { y: 3 }))).toEqual([expect.stringContaining("slipped")]);
});

test("a hand that reports whole pixels goes straight from a press between two pixels", () => {
  const drag = dragTrace({ x: 389.2, y: 248.4 }, [{ x: 200, y: 0 }], MOUSE_60);
  expect(new Set(drag.map((event) => ("y" in event ? event.y : null)))).toEqual(new Set([248]));
});

test("a drag held, carried on and let go walks the same points as one drag", () => {
  const from = { x: 10, y: 20 };
  const points = (trace: ReturnType<typeof dragTrace>) => trace.map(({ kind, x, y }) => ({ kind, x, y }));
  const whole = dragTrace(from, [{ x: 40, y: 0 }, { x: 40, y: 30 }], TRACKPAD_120, 4);
  const parts = [holdTrace(from, [{ x: 40, y: 0 }], TRACKPAD_120, 4), carryTrace({ x: 50, y: 20 }, [{ x: 0, y: 30 }], TRACKPAD_120, 4), letGoTrace({ x: 50, y: 50 })];
  expect(parts.flatMap(points)).toEqual(points(whole));
  const pan = faultlessPan();
  const joined = joinRecordings([pan, pan]);
  expect(joined.frames).toHaveLength(pan.frames.length * 2);
  expect(joined.handsOffIndex, "the hands come off in the last part").toBe(pan.frames.length + pan.handsOffIndex);
});

test("settlesWithin names a map that rests late and one that never does", () => {
  expect(settlesWithin(faultlessPan(), COAST)).toEqual([]);
  expect(settlesWithin(faultlessPan(), COAST - 1)).toHaveLength(1);
  expect(settlesWithin({ ...faultlessPan(), settledAfterFrames: null }, COAST)).toHaveLength(1);
});

test("the relations between runs name the axis that came out different", () => {
  const whole = faultlessPan();
  const short = faultlessPan((frames) => shift(frames, frames.length - 1, 4));
  expect(returnsToStart([whole], ["y"])).toEqual([]);
  expect(returnsToStart([whole], ["x"])).toHaveLength(1);
  expect(partsReachTheWhole(whole, [whole], ["x"])).toEqual([]);
  expect(partsReachTheWhole(whole, [short], ["x"])).toHaveLength(1);
  expect(stepCountsAgree(new Map([[4, whole], [8, whole]]), ["x"])).toEqual([]);
  expect(stepCountsAgree(new Map([[4, whole], [8, short]]), ["x"])).toHaveLength(1);
});

test("a broken random path is reported with its seed and cut down to the smallest one", async () => {
  const failure = checkRandomPaths({
    name: "planted fault",
    seed: 7,
    reachPx: 200,
    problemsOf: async (offsets) => (offsets.some(({ x }) => x > 50) ? ["too far right"] : []),
  });
  await expect(failure).rejects.toThrow(/: \[\{"x":51,"y":0\}(?:,\{"x":0,"y":0\})*\]\nReplay with GESTURE_SEED=\d+\ntoo far right/);
});
