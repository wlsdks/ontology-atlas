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
import { openGestureInput } from "./gesture-input";
import type { GestureFrame } from "./frame-recorder";
import type { GestureRecording } from "./gesture-stage";
import { panGains } from "./hand-gains";
import type { MapPose } from "./map-pose";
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
